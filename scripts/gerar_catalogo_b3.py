#!/usr/bin/env python3
"""
Gera o catálogo completo de identidade (ações + FIIs + FIAGROs listados na B3) da
Plataforma Fundamentalista B3 a partir de fontes oficiais B3/CVM.

Fontes (coleta documentada em CATALOGO_B3_FONTES.md):
  1. B3 — Cadastro de Instrumentos do pregão (BVBG.028.02, arquivo IN{aammdd}.zip
     da Pesquisa por Pregão): universo de instrumentos listados, com ticker,
     ISIN, categoria (SctyCtgy), especificação e nome do emissor.
     Mercado à vista lote padrão = Mkt 10. Categoria 11 = ações, 13 = units,
     6 = cotas de fundos estruturados (FII/FIAGRO/FIP/FIDC/...).
  2. B3 — COTAHIST anual: CODBDI 12 identifica fundo imobiliário negociado.
  3. CVM — Informe Mensal FII (ano corrente): ISIN + CNPJ da classe.
  4. CVM — Informe Mensal FIAGRO (últimos 3 meses): ISIN -> CNPJ da classe.
  4b. B3 — Fundos listados (fundsListedProxy/GetListFunds, tipos FIAGRO,
     FIAGRO-FII, FIAGRO-FIDC e FIAGRO-FIP): raízes dos FIAGROs listados.
  5. B3 — Empresas listadas (sistemaswebb3-listados): raiz do ticker ->
     CNPJ + código CVM da companhia.
  6. CVM — Cadastro de companhias abertas: conferência CNPJ -> CD_CVM.

Critérios de inclusão:
  - AÇÕES: Mkt 10, categoria 11, especificação ON/PN/PNA/PNB/PNC/PND/PNE/PNF
    (incl. variantes com '*'), PRA/PRB/PNV; mais categoria 13 (UNT), exceto
    unit de fundo de índice (ETF). Exclui opções, fracionário, direitos,
    recibos (REC), bônus (BNS), CPA, DIA, BDRs e ETFs (categorias próprias).
  - FIIs: Mkt 10, categoria 6, especificação CI/F11, que sejam fundo
    imobiliário por pelo menos um critério oficial: (a) negociou com
    CODBDI 12 no COTAHIST do ano; (b) ISIN presente no Informe Mensal FII
    da CVM; (c) outra classe/subclasse (mesma raiz de ticker) de fundo já
    identificado por (a)/(b); (d) nome oficial do emissor no cadastro B3
    contém a forma legal de FII ("FII", "FUNDO DE INVESTIMENTO
    IMOBILIÁRIO", "FDO INV IMOB" etc.) sem marcadores de FIAGRO/FIP/infra.
    Exclui FIAGROs (raiz na lista oficial B3, descrição do instrumento
    iniciada por FIAGRO ou ISIN no Informe FIAGRO), recibos e FIDC.
  - FIAGROs: Mkt 10, categoria 6, especificação CI/F11, cuja raiz consta da
    lista oficial de fundos listados da B3 nos tipos FIAGRO/FIAGRO-FII/
    FIAGRO-FIDC/FIAGRO-FIP, ou cuja descrição oficial do instrumento no
    cadastro B3 começa com "FIAGRO" (classes de fundo cuja raiz listada é
    outra, ex.: AERR do fundo TRAG). Inclui classes/subclasses negociáveis;
    exclui recibos (REC) e direitos. CNPJ só pelo ISIN exato no Informe
    Mensal FIAGRO (CNPJ da classe); o CNPJ do fundo na página da B3 pode
    diferir do CNPJ da classe e não é usado.
  - SETOR (ações): segmento/subsetor oficial da B3 (empresas listadas),
    quando classificado; "Não Classificados" vira ausência.

Identidade: ticker, nome oficial, classe, ISIN sempre; CNPJ/cdCvm somente
quando a ligação é inequívoca (raiz única na B3 + CNPJ com dígito
verificador válido; cdCvm preferencialmente do cadastro CVM pelo CNPJ).
Nenhum valor de cotação/LPA/VPA/DPA é gerado: ativo nasce só com identidade.

Uso: python3 scripts/gerar_catalogo_b3.py [--pregao AAAAMMDD] [--cache DIR]
Sem --pregao, usa o último pregão com arquivo IN disponível (tenta os
últimos 7 dias). Downloads ficam em cache (padrão /tmp/b3catalog).
Saída: src/services/catalogoB3.ts e CATALOGO_B3_FONTES.md
"""
import argparse, base64, collections, csv, datetime, hashlib, io, json, pathlib, re
import sys, unicodedata, urllib.request, zipfile
import xml.etree.ElementTree as ET

ROOT = pathlib.Path(__file__).resolve().parent.parent
UA = {"User-Agent": "Mozilla/5.0", "Accept": "*/*"}


def baixar(url: str, destino: pathlib.Path, forcar=False) -> pathlib.Path:
    if destino.exists() and destino.stat().st_size > 0 and not forcar:
        return destino
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=300) as r:
        destino.write_bytes(r.read())
    return destino


def local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def extrair_eqty(in_zip: pathlib.Path):
    """Lê o XML BVBG.028 mais recente dentro do IN zip (streaming)."""
    externo = zipfile.ZipFile(in_zip)
    interno_nome = [n for n in externo.namelist() if n.lower().endswith(".zip")][0]
    interno = zipfile.ZipFile(io.BytesIO(externo.read(interno_nome)))
    # geração mais nova = maior CreDtAndTm; nomes diferem só no sufixo,
    # então lê o cabeçalho de cada um
    melhor, melhor_dt = None, ""
    for nome in interno.namelist():
        with interno.open(nome) as f:
            cab = f.read(4000).decode("utf-8", "replace")
        m = re.search(r"<CreDtAndTm>([^<]+)</CreDtAndTm>", cab)
        dt = m.group(1) if m else ""
        if dt > melhor_dt:
            melhor, melhor_dt = nome, dt
    registros = []
    with interno.open(melhor) as f:
        for _, elem in ET.iterparse(f, events=("end",)):
            if local(elem.tag) == "Instrm":
                comum = {}
                for c in elem.iter():
                    ln = local(c.tag)
                    if ln in ("Asst", "Mkt", "Sgmt", "Desc") and c.text:
                        comum.setdefault(ln, c.text.strip())
                for c in elem:
                    if local(c.tag) == "InstrmInf" and len(c) and local(c[0].tag) == "EqtyInf":
                        d = {local(x.tag): (x.text.strip() if x.text else "") for x in c[0]}
                        registros.append({**comum, **d})
                elem.clear()
    return registros, melhor_dt


def cnpj_ok(s: str) -> bool:
    s = re.sub(r"\D", "", s or "").zfill(14)
    if len(s) != 14 or len(set(s)) == 1:
        return False
    for pos, pesos in [(12, [5,4,3,2,9,8,7,6,5,4,3,2]), (13, [6,5,4,3,2,9,8,7,6,5,4,3,2])]:
        total = sum(int(s[i]) * pesos[i] for i in range(pos))
        d = 0 if total % 11 < 2 else 11 - total % 11
        if d != int(s[pos]):
            return False
    return True


def fmt_cnpj(s: str) -> str:
    s = re.sub(r"\D", "", s).zfill(14)
    return f"{s[:2]}.{s[2:5]}.{s[5:8]}/{s[8:12]}-{s[12:]}"


def norm(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", (s or "").upper())
                   if not unicodedata.combining(c))


def spec(r) -> str:
    partes = (r.get("SpcfctnCd", "") or "").split()
    return partes[0] if partes else ""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pregao", help="AAAAMMDD do arquivo de instrumentos")
    ap.add_argument("--cache", default="/tmp/b3catalog")
    args = ap.parse_args()
    cache = pathlib.Path(args.cache)
    cache.mkdir(parents=True, exist_ok=True)
    hoje = datetime.date.today()

    # 1) Instrumentos B3 (IN) — último pregão disponível
    pregao = None
    candidatos = []
    if args.pregao:
        candidatos = [datetime.datetime.strptime(args.pregao, "%Y%m%d").date()]
    else:
        candidatos = [hoje - datetime.timedelta(days=i) for i in range(0, 8)]
    in_zip = None
    for d in candidatos:
        nome = f"IN{d:%y%m%d}.zip"
        destino = cache / nome
        try:
            baixar(f"https://www.b3.com.br/pesquisapregao/download?filelist={nome}", destino)
            z = zipfile.ZipFile(destino)
            if not any(n.lower().endswith(".zip") for n in z.namelist()):
                # cache inválido (ex.: ZIP interno salvo com o mesmo nome): rebaixa
                baixar(f"https://www.b3.com.br/pesquisapregao/download?filelist={nome}",
                       destino, forcar=True)
                z = zipfile.ZipFile(destino)
            if any(n.lower().endswith(".zip") for n in z.namelist()):
                pregao, in_zip = d, destino
                break
        except Exception as e:
            print(f"  IN {d}: indisponível ({e})", file=sys.stderr)
    if not in_zip:
        sys.exit("Arquivo de instrumentos B3 indisponível para os dias tentados.")
    print(f"Pregão dos instrumentos: {pregao}")
    eqty, geracao = extrair_eqty(in_zip)
    vista = [r for r in eqty if r.get("Mkt") == "10"]
    print(f"Instrumentos EqtyInf: {len(eqty)}; à vista (Mkt 10): {len(vista)}")

    # 2) COTAHIST anual — BDI 12 (FII negociado)
    ano = pregao.year
    cot_zip = baixar(
        f"https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_A{ano}.ZIP",
        cache / f"COTAHIST_A{ano}.ZIP")
    bdi12 = set()
    z = zipfile.ZipFile(cot_zip)
    with z.open(z.namelist()[0]) as f:
        for raw in f:
            l = raw.decode("latin1")
            if l[:2] == "01" and l[24:27].strip() == "010" and l[10:12].strip() == "12":
                bdi12.add(l[12:24].strip())
    print(f"COTAHIST {ano}: tickers BDI 12 = {len(bdi12)}")

    # 3) Informe Mensal FII CVM (ano do pregão) — ISIN -> CNPJ (mais recente)
    inf_zip = baixar(
        f"https://dados.cvm.gov.br/dados/FII/DOC/INF_MENSAL/DADOS/inf_mensal_fii_{ano}.zip",
        cache / f"inf_mensal_fii_{ano}.zip")
    z = zipfile.ZipFile(inf_zip)
    geral = [n for n in z.namelist() if "geral" in n][0]
    linhas = list(csv.DictReader(io.StringIO(z.read(geral).decode("latin1")), delimiter=";"))
    inf_fii = {}
    for r in linhas:
        isin = r["Codigo_ISIN"].strip()
        if len(isin) == 12 and (isin not in inf_fii or r["Data_Referencia"] > inf_fii[isin]["Data_Referencia"]):
            inf_fii[isin] = r
    print(f"Informe FII {ano}: ISINs = {len(inf_fii)}")

    # 4) Informe FIAGRO — mês completo mais recente (tenta até 4 meses atrás)
    # União dos últimos 3 meses: o mês mais recente costuma estar incompleto
    # (entregas em andamento) e a exclusão precisa ser a mais completa possível.
    agro_isin, agro_refs, inf_fiagro = set(), [], {}
    for i in range(1, 4):
        ref = (pregao.replace(day=1) - datetime.timedelta(days=30 * i)).strftime("%Y%m")
        destino = cache / f"inf_mensal_fiagro_{ref}.zip"
        try:
            baixar(f"https://dados.cvm.gov.br/dados/FIAGRO/DOC/INF_MENSAL/DADOS/inf_mensal_fiagro_{ref}.zip", destino)
            z = zipfile.ZipFile(destino)
            csv_nome = [n for n in z.namelist() if "subclasse" not in n][0]
            arows = list(csv.DictReader(io.StringIO(z.read(csv_nome).decode("latin1")), delimiter=";"))
            for r in arows:
                isin = r["Codigo_ISIN"].strip()
                if len(isin) == 12:
                    agro_isin.add(isin)
                    if isin not in inf_fiagro or r["Data_Referencia"] > inf_fiagro[isin]["Data_Referencia"]:
                        inf_fiagro[isin] = r
            agro_refs.append(ref)
        except Exception as e:
            print(f"  FIAGRO {ref}: indisponível ({e})", file=sys.stderr)
    agro_ref = "+".join(agro_refs)
    print(f"Informe FIAGRO {agro_ref}: ISINs = {len(agro_isin)}")

    # 5) Empresas listadas B3 — raiz -> CNPJ/código CVM
    emp_cache = cache / "b3_empresas.json"
    if emp_cache.exists():
        empresas = json.loads(emp_cache.read_text())
    else:
        empresas, pagina = [], 1
        while True:
            payload = base64.b64encode(json.dumps(
                {"language": "pt-br", "pageNumber": pagina, "pageSize": 120}).encode()).decode()
            url = f"https://sistemaswebb3-listados.b3.com.br/listedCompaniesProxy/CompanyCall/GetInitialCompanies/{payload}"
            req = urllib.request.Request(url, headers={**UA, "Accept": "application/json"})
            dados = json.loads(urllib.request.urlopen(req, timeout=60).read())
            empresas += dados["results"]
            if len(empresas) >= dados["page"]["totalRecords"]:
                break
            pagina += 1
        emp_cache.write_text(json.dumps(empresas, ensure_ascii=False))
    por_raiz = {e["issuingCompany"]: e for e in empresas if e.get("issuingCompany")}
    print(f"Empresas listadas B3: {len(empresas)}")

    # 5b) Fundos listados B3 — raízes dos FIAGROs (tipos oficiais)
    fiagro_cache = cache / "b3_fundos_fiagro.json"
    if fiagro_cache.exists():
        fundos_fiagro = json.loads(fiagro_cache.read_text())
    else:
        fundos_fiagro = []
        for tipo in ["FIAGRO", "FIAGRO-FII", "FIAGRO-FIDC", "FIAGRO-FIP"]:
            pagina = 1
            while True:
                payload = base64.b64encode(json.dumps(
                    {"language": "pt-br", "pageNumber": pagina, "pageSize": 120,
                     "typeFund": tipo}).encode()).decode()
                url = ("https://sistemaswebb3-listados.b3.com.br/fundsListedProxy/"
                       f"Search/GetListFunds/{payload}")
                req = urllib.request.Request(url, headers={**UA, "Accept": "application/json"})
                dados = json.loads(urllib.request.urlopen(req, timeout=60).read())
                for r in dados["results"]:
                    fundos_fiagro.append({**r, "typeFund": tipo})
                if pagina >= (dados["page"]["totalPages"] or 1):
                    break
                pagina += 1
        fiagro_cache.write_text(json.dumps(fundos_fiagro, ensure_ascii=False))
    raizes_fiagro = {f["acronym"] for f in fundos_fiagro if f.get("acronym")}
    print(f"Fundos FIAGRO listados B3: {len(fundos_fiagro)} registros, {len(raizes_fiagro)} raízes")

    # 6) Cadastro companhias CVM — CNPJ -> CD_CVM
    cad = baixar("https://dados.cvm.gov.br/dados/CIA_ABERTA/CAD/DADOS/cad_cia_aberta.csv",
                 cache / "cad_cia_aberta.csv")
    cad_rows = list(csv.DictReader(io.StringIO(cad.read_bytes().decode("latin1")), delimiter=";"))
    cad_por_cnpj = {re.sub(r"\D", "", r["CNPJ_CIA"]): r for r in cad_rows}

    # ---- AÇÕES + UNITS ----
    specs_acao = {"ON", "PN", "PNA", "PNB", "PNC", "PND", "PNE", "PNF",
                  "PNA*", "PNB*", "PNC*", "PND*", "PNE*", "PNF*", "PRA", "PRB", "PNV"}
    acoes = []
    for r in vista:
        eh_acao = r.get("SctyCtgy") == "11" and spec(r) in specs_acao
        eh_unit = r.get("SctyCtgy") == "13" and spec(r) == "UNT" \
            and "ETF" not in norm(r.get("CrpnNm")) and "FUNDO DE INDICE" not in norm(r.get("CrpnNm"))
        if not (eh_acao or eh_unit):
            continue
        item = {"ticker": r["TckrSymb"], "nome": (r.get("CrpnNm") or "").strip(),
                "classe": "AÇÃO", "isin": r.get("ISIN", ""), "especificacao": spec(r).rstrip("*")}
        emp = por_raiz.get(r["TckrSymb"][:4])
        if emp:
            setor = (emp.get("segment") or "").strip()
            if setor and setor not in ("Não Classificados", "Não Classificado"):
                item["setor"] = setor
        if emp and cnpj_ok(emp.get("cnpj", "")):
            cnpj = re.sub(r"\D", "", emp["cnpj"]).zfill(14)
            item["cnpj"] = fmt_cnpj(cnpj)
            cad_cia = cad_por_cnpj.get(cnpj)
            if cad_cia and cad_cia["CD_CVM"].strip():
                item["cdCvm"] = cad_cia["CD_CVM"].strip().zfill(6)
            elif str(emp.get("codeCVM", "")).isdigit() and int(emp["codeCVM"]) < 900000:
                item["cdCvm"] = str(emp["codeCVM"]).zfill(6)
        acoes.append(item)

    # ---- FIAGROs (identificados antes dos FIIs, para auditoria cruzada) ----
    cat6 = [r for r in vista if r.get("SctyCtgy") == "6"]
    specs_excluidas = {"REC", "FIDC", "FID", "FIDCEA"}

    def eh_fiagro(r):
        return spec(r) in ("CI", "F11") and (
            r["TckrSymb"][:4] in raizes_fiagro
            or norm(r.get("Desc")).startswith("FIAGRO")
        )

    tickers_fiagro = {r["TckrSymb"] for r in cat6 if eh_fiagro(r)}
    fiagros, criterios_fiagro = [], collections.Counter()
    for r in cat6:
        if r["TckrSymb"] not in tickers_fiagro:
            continue
        criterios_fiagro["RAIZ_LISTA_B3" if r["TckrSymb"][:4] in raizes_fiagro
                         else "DESCRICAO_INSTRUMENTO"] += 1
        item = {"ticker": r["TckrSymb"], "nome": (r.get("CrpnNm") or "").strip(),
                "classe": "FIAGRO", "isin": r.get("ISIN", ""), "especificacao": "CI"}
        inf = inf_fiagro.get(r.get("ISIN"))
        if inf and cnpj_ok(inf["CNPJ_Classe"]):
            item["cnpj"] = fmt_cnpj(inf["CNPJ_Classe"])
        fiagros.append(item)

    # ---- FIIs ----
    semente = {r["TckrSymb"] for r in cat6
               if (r["TckrSymb"] in bdi12 or r.get("ISIN") in inf_fii)
               and r.get("ISIN") not in agro_isin
               and r["TckrSymb"] not in tickers_fiagro
               and spec(r) not in specs_excluidas}
    raizes = {t[:4] for t in semente}
    pat_fii = re.compile(r"(\bFII\b|FUNDO DE INVESTIMENTO IMOBILI|FDO\.? INV\.? IMOB|"
                         r"FUNDO INV\.? IMOB|FUN DE INV IMOB|INVESTIMENTO IMOBILI|"
                         r"FDO DE INV IMOB|FUNDO DE INV\.? IMOB|FUND DE INVEST IMOB|"
                         r"FUNDO DE INVEST IMOB|FDO\.? INVEST\.? IMOB)")
    pat_excl = re.compile(r"(FIAGRO|FIP\b|INFRA|FIDC|AGRO)")
    fiis, criterios = [], collections.Counter()
    for r in cat6:
        nome_norm = norm(r.get("CrpnNm"))
        por_nome = bool(pat_fii.search(nome_norm)) and not pat_excl.search(nome_norm)
        criterio = None
        if r["TckrSymb"] in bdi12:
            criterio = "BDI12"
        elif r.get("ISIN") in inf_fii:
            criterio = "INFORME_CVM"
        elif r["TckrSymb"][:4] in raizes:
            criterio = "CLASSE_MESMA_RAIZ"
        elif por_nome:
            criterio = "NOME_OFICIAL_FII"
        if (not criterio or r.get("ISIN") in agro_isin
                or r["TckrSymb"] in tickers_fiagro or spec(r) in specs_excluidas):
            continue
        criterios[criterio] += 1
        item = {"ticker": r["TckrSymb"], "nome": (r.get("CrpnNm") or "").strip(),
                "classe": "FII", "isin": r.get("ISIN", ""), "especificacao": "CI"}
        inf = inf_fii.get(r.get("ISIN"))
        if inf and cnpj_ok(inf["CNPJ_Fundo_Classe"]):
            item["cnpj"] = fmt_cnpj(inf["CNPJ_Fundo_Classe"])
        fiis.append(item)

    catalogo = acoes + fiis + fiagros
    catalogo.sort(key=lambda x: x["ticker"])
    # Auditoria: nenhum FIAGRO pode ter entrado como FII (e vice-versa).
    assert not ({x["ticker"] for x in fiis} & tickers_fiagro), "FIAGRO classificado como FII"
    assert {x["ticker"] for x in fiagros} == tickers_fiagro

    # validações duras
    tickers = [x["ticker"] for x in catalogo]
    isins = [x["isin"] for x in catalogo if x["isin"]]
    assert len(tickers) == len(set(tickers)), "ticker duplicado"
    assert len(isins) == len(set(isins)), "ISIN duplicado"
    assert all(len(x["isin"]) == 12 for x in catalogo), "ISIN inválido"
    assert all(x["nome"] for x in catalogo), "nome vazio"

    cont = collections.Counter(x["classe"] for x in catalogo)
    sem_cnpj = collections.Counter(x["classe"] for x in catalogo if not x.get("cnpj"))
    sem_cdcvm = sum(1 for x in acoes if not x.get("cdCvm"))
    # Versão muda sempre que o conteúdo do catálogo muda (mesmo pregão),
    # para a migração da biblioteca existente rodar de novo.
    digest = hashlib.sha256(json.dumps(
        [(x["ticker"], x["classe"], x["isin"], x.get("setor", "")) for x in catalogo],
        ensure_ascii=False).encode()).hexdigest()[:8]
    versao = f"{pregao:%Y%m%d}-{digest}"
    acoes_com_setor = sum(1 for x in acoes if x.get("setor"))
    print(f"Catálogo: {dict(cont)} total={len(catalogo)} sem CNPJ={dict(sem_cnpj)} "
          f"ações sem cdCvm={sem_cdcvm} critérios FII={dict(criterios)} "
          f"critérios FIAGRO={dict(criterios_fiagro)} ações com setor={acoes_com_setor}")

    # ---- saída TS (tuplas compactas) ----
    def ts_str(s):
        return json.dumps(s, ensure_ascii=False)
    linhas_ts = []
    for x in catalogo:
        linhas_ts.append("  [%s, %s, %s, %s, %s, %s, %s, %s]," % (
            ts_str(x["ticker"]), ts_str(x["nome"]), ts_str(x["classe"]), ts_str(x["isin"]),
            ts_str(x.get("cnpj", "")), ts_str(x.get("cdCvm", "")), ts_str(x["especificacao"]),
            ts_str(x.get("setor", ""))))
    ts = f'''/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Catálogo completo de identidade B3 — GERADO por scripts/gerar_catalogo_b3.py
 * a partir de fontes oficiais B3/CVM. Não editar à mão: regenerar o script.
 * Fontes, critérios e contagens: CATALOGO_B3_FONTES.md
 *
 * Cada registro é só identidade (ticker, nome oficial, classe, ISIN e,
 * quando a ligação oficial é inequívoca, CNPJ/código CVM). Nenhum valor de
 * cotação/LPA/VPA/DPA é incluído: o ativo nasce aguardando importação das
 * bases (COTAHIST/DFP/informe), sem valuation fabricado.
 */
import type {{ ClasseAtivo }} from '../types';

export const CATALOGO_B3_VERSAO = '{versao}';
export const CATALOGO_B3_DATA_COLETA = '{hoje.isoformat()}';
export const CATALOGO_B3_PREGAO_INSTRUMENTOS = '{pregao.isoformat()}';

export interface IdentidadeCatalogoB3 {{
  ticker: string;
  nome: string;
  classe: ClasseAtivo;
  isin: string;
  cnpj?: string;
  cdCvm?: string;
  especificacao: string;
  /** Segmento/subsetor oficial B3 (só ações classificadas). */
  setor?: string;
}}

// [ticker, nome, classe, isin, cnpj, cdCvm, especificacao, setor] — '' = ausente
const REGISTROS: Array<[string, string, ClasseAtivo, string, string, string, string, string]> = [
{chr(10).join(linhas_ts)}
];

export const CATALOGO_B3_COMPLETO: IdentidadeCatalogoB3[] = REGISTROS.map(
  ([ticker, nome, classe, isin, cnpj, cdCvm, especificacao, setor]) => ({{
    ticker,
    nome,
    classe,
    isin,
    ...(cnpj ? {{ cnpj }} : {{}}),
    ...(cdCvm ? {{ cdCvm }} : {{}}),
    especificacao,
    ...(setor ? {{ setor }} : {{}})
  }})
);
'''
    (ROOT / "src/services/catalogoB3.ts").write_text(ts, encoding="utf-8")

    md = f"""# Catálogo completo B3 — fontes, critérios e contagens

Gerado por `scripts/gerar_catalogo_b3.py` em {hoje.isoformat()} (coleta),
pregão de referência dos instrumentos: **{pregao.isoformat()}** (geração do
arquivo BVBG.028: {geracao}). Versão do catálogo: `{versao}`.

## Contagens

| Classe | Ativos | Sem CNPJ ligado |
|---|---:|---:|
| AÇÃO (ON/PN/PNA/PNB/PNC/PND/PNE/PNF/PRA/PRB/PNV + units) | {cont['AÇÃO']} | {sem_cnpj['AÇÃO']} |
| FII (incl. classes/subclasses negociáveis) | {cont['FII']} | {sem_cnpj['FII']} |
| FIAGRO (incl. classes/subclasses negociáveis) | {cont['FIAGRO']} | {sem_cnpj['FIAGRO']} |
| **Total** | **{len(catalogo)}** | **{sum(sem_cnpj.values())}** |

Ações sem código CVM ligado: {sem_cdcvm} (campo fica ausente, nunca estimado).
Ações com segmento/subsetor oficial B3 classificado: {acoes_com_setor} de {cont['AÇÃO']}
(as demais ficam sem setor — comparativo setorial indisponível, sem chute).
Ticker e ISIN são únicos em todo o catálogo (validado no gerador).

## Fontes oficiais

1. **B3 — Cadastro de Instrumentos do pregão (BVBG.028.02)**, arquivo
   `IN{pregao:%y%m%d}.zip` da Pesquisa por Pregão
   (`https://www.b3.com.br/pesquisapregao/download?filelist=IN{pregao:%y%m%d}.zip`):
   universo de instrumentos listados com ticker, ISIN, categoria
   (`SctyCtgy`), especificação e nome oficial do emissor. Mercado à vista
   lote padrão = `Mkt 10`; categoria 11 = ações, 13 = units, 6 = cotas de
   fundos estruturados.
2. **B3 — COTAHIST anual {ano}**
   (`https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_A{ano}.ZIP`):
   `CODBDI 12` identifica fundo imobiliário que negociou no ano
   ({len(bdi12)} tickers).
3. **CVM — Informe Mensal FII {ano}**
   (`https://dados.cvm.gov.br/dados/FII/DOC/INF_MENSAL/DADOS/inf_mensal_fii_{ano}.zip`):
   ISIN + CNPJ da classe ({len(inf_fii)} ISINs no ano).
4. **CVM — Informe Mensal FIAGRO {agro_ref}**
   (`https://dados.cvm.gov.br/dados/FIAGRO/DOC/INF_MENSAL/DADOS/inf_mensal_fiagro_{agro_ref}.zip`):
   ISIN + CNPJ da classe ({len(agro_isin)} ISINs); também exclui esses ISINs
   da lista de FIIs.
5. **B3 — Empresas listadas**
   (`https://sistemaswebb3-listados.b3.com.br/listedCompaniesProxy/CompanyCall/GetInitialCompanies/...`):
   raiz do ticker → CNPJ, código CVM e segmento/subsetor da companhia
   ({len(empresas)} registros).
6. **B3 — Fundos listados** (`fundsListedProxy/Search/GetListFunds`, tipos
   FIAGRO/FIAGRO-FII/FIAGRO-FIDC/FIAGRO-FIP): {len(fundos_fiagro)} registros,
   {len(raizes_fiagro)} raízes de FIAGRO listados.
7. **CVM — Cadastro de companhias abertas**
   (`https://dados.cvm.gov.br/dados/CIA_ABERTA/CAD/DADOS/cad_cia_aberta.csv`):
   conferência CNPJ → `CD_CVM` (fonte preferencial do código CVM).

## Critérios de inclusão/exclusão

- **Ações**: `Mkt 10`, categoria 11, especificação ON/PN/PNA/PNB/PNC/PND/
  PNE/PNF (incl. variantes `*`), PRA/PRB/PNV; mais categoria 13 (UNT),
  exceto unit de fundo de índice. Excluídos: opções, fracionário,
  direitos, recibos (REC), bônus (BNS), CPA, DIA, BDRs e ETFs (categorias
  próprias no cadastro). Inclui papéis ilíquidos e de balcão que constam do
  cadastro de instrumentos à vista — "listado" não exige ter negociado.
- **FIIs**: `Mkt 10`, categoria 6, especificação CI/F11, identificados como
  fundo imobiliário por critério oficial, nesta ordem:
  BDI 12 no COTAHIST do ano ({criterios['BDI12']}); ISIN no Informe Mensal
  FII da CVM ({criterios['INFORME_CVM']}); classe/subclasse de mesma raiz de
  fundo já identificado ({criterios['CLASSE_MESMA_RAIZ']}); nome oficial do
  emissor no cadastro B3 com a forma legal de FII e sem marcadores de
  FIAGRO/FIP/infraestrutura ({criterios['NOME_OFICIAL_FII']}). Excluídos:
  FIAGROs (critério abaixo), recibos, FIDC/FIP/infraestrutura e demais
  fundos da categoria 6 sem identificação imobiliária. Auditoria do
  gerador: nenhum ticker FIAGRO entra como FII.
- **FIAGROs**: `Mkt 10`, categoria 6, especificação CI/F11, identificados
  pela raiz na lista oficial de fundos listados da B3
  ({criterios_fiagro['RAIZ_LISTA_B3']} tickers) ou pela descrição oficial do
  instrumento iniciada por "FIAGRO" ({criterios_fiagro['DESCRICAO_INSTRUMENTO']}
  tickers — classes AERR do fundo listado como TRAG, sem instrumento com a
  raiz TRAG no pregão de referência). Inclui classes/subclasses negociáveis
  (ex.: AGBI15, HCRA13/20/21); exclui recibos de subscrição (REC, categoria
  9) e direitos. CNPJ somente pelo ISIN exato no Informe Mensal FIAGRO
  (CNPJ da classe); sem ISIN no informe, o CNPJ fica ausente — o CNPJ do
  fundo exibido pela B3 pode diferir do CNPJ da classe (ex.: FZDA11) e
  geraria conflito na reconciliação do informe. O caso histórico
  "FIAGRO MULTI CREDITO" não consta das fontes atuais com ticker/ISIN/CNPJ
  ligáveis e segue pendente, sem vínculo por nome.
- **CNPJ/código CVM** só entram quando a ligação é inequívoca: ações pela
  raiz única do ticker no cadastro de empresas listadas da B3, com CNPJ de
  dígito verificador válido e código CVM conferido no cadastro da CVM pelo
  CNPJ; FIIs pelo ISIN exato no Informe Mensal. Sem ligação segura, o campo
  fica ausente (contado na tabela acima) — nunca completado por nome
  parecido. A classificação de FII pelo nome oficial (critério 4) não liga
  registros entre bases: só decide a classe do instrumento já listado, e a
  reconciliação de importação continua proibindo vínculo por nome.
- **Sem valores inventados**: o catálogo é só identidade. Cotação/LPA/VPA/
  DPA nascem ausentes ("aguardando importação das bases") e só são
  preenchidos pela importação COTAHIST/DFP/informe ou edição manual.

## Limitações conhecidas

- O cadastro de instrumentos é o do pregão de referência; listagens/
  deslistagens posteriores entram na próxima regeneração do catálogo.
- Parte dos FIIs/FIAGROs não tem CNPJ ligado porque o ISIN da classe
  negociável não consta do Informe Mensal (classes novas/subclasses ou
  entrega em atraso); a importação do informe reconcilia esses casos por
  ISIN quando o registro aparecer, ou por associação manual — sem chute.
- Ações de companhias sem raiz no cadastro de empresas listadas (ex.:
  balcão não organizado) ficam sem CNPJ/código CVM; o COTAHIST reconcilia
  por ISIN/ticker e a DFP desses emissores segue para associação manual.
"""
    (ROOT / "CATALOGO_B3_FONTES.md").write_text(md, encoding="utf-8")
    print("Escritos: src/services/catalogoB3.ts, CATALOGO_B3_FONTES.md")


if __name__ == "__main__":
    main()
