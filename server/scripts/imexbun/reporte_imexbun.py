"""Muestra ETA y estado por BL a partir del "Reporte Diario" de IMEXBUN.

Busca en el buzón el último correo de IMEXBUN, descarga el Excel adjunto y lo
resume en pantalla. Solo lee: no marca correos, no guarda archivos y no toca la
base de datos de RicoSoft.

Uso (desde esta carpeta):
    .venv\\Scripts\\python reporte_imexbun.py
    .venv\\Scripts\\python reporte_imexbun.py --bl EGLV100600005094
    .venv\\Scripts\\python reporte_imexbun.py --archivo C:\\ruta\\reporte.xls

El acceso al correo usa la misma cuenta de servicio que RicoSoft
(IMPORTACIONES_EMAIL_SERVICE_ACCOUNT_JSON, de server/.env o del entorno).
"""

import argparse
import base64
import json
import os
import re
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import xlrd

BUZON = "auxiliar.compras@ricol.com.co"
REMITENTE = "synergysoft@imexbun.com"
GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me"
ENV_SERVIDOR = Path(__file__).resolve().parents[2] / ".env"
COLOMBIA = timezone(timedelta(hours=-5))

COLUMNAS = {
    "PEDIDO": "pedido",
    "DO": "do",
    "SUCURSAL": "sucursal",
    "ACTIVIDAD ACTUAL": "actividad",
    "ETA": "eta",
    "LLEGA MCIA": "llegada",
    "DOCUMENTO TRANSPORTE": "bl",
    "LEVANTE": "levante",
    "FECHA LIBERACION": "liberacion",
    "FECHA RETIRO TOTAL": "retiro",
    "COMENTARIOS": "comentarios",
}

# Cada anotación del historial empieza con "dd/mm/aaaa hh:mm ".
INICIO_ANOTACION = re.compile(r"(\d{2}/\d{2}/\d{4} \d{2}:\d{2})\s")


class ErrorReporte(Exception):
    """Algo impide leer el reporte; el mensaje se muestra tal cual."""


# --- Lectura del Excel ---------------------------------------------------


def leer_filas(contenido: bytes) -> list[list]:
    """Filas de la primera hoja, con las celdas de fecha convertidas a `date`."""
    try:
        libro = xlrd.open_workbook(file_contents=contenido)
    except Exception as error:
        raise ErrorReporte(f"El adjunto no es un Excel .xls legible: {error}") from error
    hoja = libro.sheet_by_index(0)
    filas = []
    for i in range(hoja.nrows):
        fila = []
        for celda in hoja.row(i):
            if celda.ctype == xlrd.XL_CELL_DATE:
                fila.append(xlrd.xldate_as_datetime(celda.value, libro.datemode).date())
            else:
                fila.append(celda.value)
        filas.append(fila)
    return filas


def extraer_operaciones(filas: list[list]) -> list[dict]:
    """Una operación por fila con datos; las filas que solo traen comentario
    son la continuación del comentario anterior (el texto largo se desborda)."""
    for numero, fila in enumerate(filas):
        titulos = [str(v).strip().upper() for v in fila]
        if "DOCUMENTO TRANSPORTE" in titulos:
            break
    else:
        raise ErrorReporte("El Excel no tiene la columna DOCUMENTO TRANSPORTE: cambió el formato.")

    faltan = [c for c in COLUMNAS if c not in titulos]
    if faltan:
        raise ErrorReporte(f"Faltan columnas en el Excel: {', '.join(faltan)}.")
    posicion = {clave: titulos.index(titulo) for titulo, clave in COLUMNAS.items()}

    operaciones: list[dict] = []
    for fila in filas[numero + 1 :]:
        datos = {clave: fila[i] for clave, i in posicion.items()}
        comentario = str(datos.pop("comentarios"))
        if any(str(v).strip() for v in datos.values()):
            operaciones.append({**datos, "comentarios": comentario})
        elif operaciones:
            operaciones[-1]["comentarios"] += comentario
    return operaciones


# --- Historial de comentarios --------------------------------------------


def a_fecha(texto: str) -> date | None:
    try:
        return datetime.strptime(texto.strip(), "%d/%m/%Y").date()
    except ValueError:
        return None


def leer_historial(comentarios: str) -> list[dict]:
    """Anotaciones del comentario, de la más reciente a la más antigua."""
    partes = INICIO_ANOTACION.split(comentarios)
    historial = []
    for momento, texto in zip(partes[1::2], partes[2::2]):
        try:
            cuando = datetime.strptime(momento, "%d/%m/%Y %H:%M")
        except ValueError:
            continue
        eta = re.search(r"ETA:\s*(\d{2}/\d{2}/\d{4})", texto)
        estado = {}
        for trozo in texto.split("/ "):
            clave, separador, valor = trozo.partition(":")
            if separador and clave.strip().upper() != "ETA":
                estado[clave.strip()] = valor.strip().rstrip("/").strip()
        historial.append(
            {"cuando": cuando, "eta": a_fecha(eta.group(1)) if eta else None, "estado": estado}
        )
    return sorted(historial, key=lambda a: a["cuando"], reverse=True)


def cambios_de_eta(historial: list[dict]) -> list[tuple[datetime, date, date]]:
    """(cuándo se informó, ETA anterior, ETA nueva), del más reciente al más antiguo."""
    cambios = []
    anterior = None
    for anotacion in reversed(historial):
        if anotacion["eta"] is None:
            continue
        if anterior and anotacion["eta"] != anterior:
            cambios.append((anotacion["cuando"], anterior, anotacion["eta"]))
        anterior = anotacion["eta"]
    return cambios[::-1]


# --- Filtro por BL --------------------------------------------------------


def normalizar_bl(bl: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(bl).upper())


def filtrar_por_bl(operaciones: list[dict], bl: str) -> list[dict]:
    """Coincidencia exacta; si no la hay, por los últimos caracteres (mínimo 8),
    la misma regla que usa RicoSoft para asociar un BL."""
    buscado = normalizar_bl(bl)
    exactas = [o for o in operaciones if normalizar_bl(o["bl"]) == buscado]
    if exactas or len(buscado) < 8:
        return exactas
    resultado = []
    for operacion in operaciones:
        propio = normalizar_bl(operacion["bl"])
        if len(propio) >= 8 and (propio.endswith(buscado) or buscado.endswith(propio)):
            resultado.append(operacion)
    return resultado


# --- Salida ---------------------------------------------------------------


def texto(valor) -> str:
    if isinstance(valor, date):
        return valor.strftime("%d/%m/%Y")
    return str(valor).strip() or "-"


def resumir(operacion: dict) -> str:
    historial = leer_historial(operacion["comentarios"])
    lineas = [
        f"BL {texto(operacion['bl'])}  |  Pedido {texto(operacion['pedido'])}  |  DO {texto(operacion['do'])}",
        f"  Actividad actual : {texto(operacion['actividad'])} ({texto(operacion['sucursal'])})",
        f"  ETA              : {texto(operacion['eta'])}",
        f"  Llegada mercancía: {texto(operacion['llegada'])}",
        f"  Levante          : {texto(operacion['levante'])}",
        f"  Liberación       : {texto(operacion['liberacion'])}",
        f"  Retiro total     : {texto(operacion['retiro'])}",
    ]
    if not historial:
        lineas.append("  Sin anotaciones en el historial.")
        return "\n".join(lineas)

    ultima = historial[0]
    lineas.append(f"  Última anotación : {ultima['cuando']:%d/%m/%Y %H:%M}")
    if ultima["eta"] and ultima["eta"] != operacion["eta"]:
        lineas.append(
            f"  OJO: la anotación dice ETA {texto(ultima['eta'])}, distinta a la columna ETA."
        )
    lineas += [f"    {clave}: {valor}" for clave, valor in ultima["estado"].items()]
    cambios = cambios_de_eta(historial)
    if cambios:
        lineas.append("  Cambios de ETA:")
        lineas += [
            f"    {cuando:%d/%m/%Y}: {texto(antes)} -> {texto(despues)}"
            for cuando, antes, despues in cambios
        ]
    return "\n".join(lineas)


# --- Gmail ----------------------------------------------------------------


def credenciales_de_servicio() -> dict:
    crudo = os.environ.get("IMPORTACIONES_EMAIL_SERVICE_ACCOUNT_JSON")
    if not crudo:
        from dotenv import dotenv_values

        crudo = dotenv_values(ENV_SERVIDOR).get("IMPORTACIONES_EMAIL_SERVICE_ACCOUNT_JSON")
    if not crudo:
        raise ErrorReporte("Falta IMPORTACIONES_EMAIL_SERVICE_ACCOUNT_JSON (server/.env).")
    try:
        return json.loads(crudo)
    except json.JSONDecodeError:
        # Sin encadenar el error: su detalle podría mostrar parte de la clave.
        raise ErrorReporte("IMPORTACIONES_EMAIL_SERVICE_ACCOUNT_JSON no es un JSON válido.") from None


def descargar_ultimo_reporte(buzon: str) -> tuple[datetime, bytes]:
    """(fecha del correo, contenido del .xls) del reporte más reciente."""
    from google.auth.transport.requests import AuthorizedSession
    from google.oauth2 import service_account

    credenciales = service_account.Credentials.from_service_account_info(
        credenciales_de_servicio(),
        scopes=["https://www.googleapis.com/auth/gmail.readonly"],
        subject=buzon,
    )
    sesion = AuthorizedSession(credenciales)

    def pedir(ruta: str, **parametros) -> dict:
        respuesta = sesion.get(f"{GMAIL}/{ruta}", params=parametros, timeout=60)
        if not respuesta.ok:
            raise ErrorReporte(f"Gmail respondió {respuesta.status_code} al leer {buzon}.")
        return respuesta.json()

    encontrados = pedir("messages", q=f"from:{REMITENTE} has:attachment", maxResults=1)
    if not encontrados.get("messages"):
        raise ErrorReporte(f"No hay correos de {REMITENTE} con adjunto en {buzon}.")
    correo = pedir(f"messages/{encontrados['messages'][0]['id']}", format="full")

    partes = [correo["payload"]]
    while partes:
        parte = partes.pop()
        partes += parte.get("parts", [])
        adjunto_id = parte.get("body", {}).get("attachmentId")
        if adjunto_id and parte.get("filename", "").lower().endswith(".xls"):
            datos = pedir(f"messages/{correo['id']}/attachments/{adjunto_id}")["data"]
            fecha = datetime.fromtimestamp(int(correo["internalDate"]) / 1000, COLOMBIA)
            return fecha, base64.urlsafe_b64decode(datos + "=" * (-len(datos) % 4))
    raise ErrorReporte("El último correo de IMEXBUN no trae un archivo .xls.")


def main() -> int:
    opciones = argparse.ArgumentParser(description="ETA y estado por BL del reporte de IMEXBUN.")
    opciones.add_argument("--bl", help="muestra solo ese documento de transporte")
    opciones.add_argument("--buzon", default=BUZON, help=f"buzón a leer (por defecto {BUZON})")
    opciones.add_argument("--archivo", help="lee un .xls ya descargado, sin ir al correo")
    args = opciones.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")

    try:
        if args.archivo:
            contenido = Path(args.archivo).read_bytes()
            origen = f"archivo {args.archivo}"
        else:
            fecha, contenido = descargar_ultimo_reporte(args.buzon)
            origen = f"correo del {fecha:%d/%m/%Y %H:%M}"
        operaciones = extraer_operaciones(leer_filas(contenido))
    except (ErrorReporte, OSError) as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1

    print(f"Reporte IMEXBUN ({origen}): {len(operaciones)} operaciones\n")
    if args.bl:
        operaciones = filtrar_por_bl(operaciones, args.bl)
        if not operaciones:
            print(f"El BL {args.bl} no aparece en este reporte.")
            return 2
    print("\n\n".join(resumir(o) for o in operaciones))
    return 0


if __name__ == "__main__":
    sys.exit(main())
