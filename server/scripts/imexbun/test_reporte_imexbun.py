"""Pruebas con datos inventados: .venv\\Scripts\\python -m unittest -v"""

import unittest
from datetime import date

from reporte_imexbun import (
    COLUMNAS,
    ErrorReporte,
    cambios_de_eta,
    extraer_operaciones,
    filtrar_por_bl,
    leer_historial,
    resumir,
)

TITULOS = list(COLUMNAS)


def fila(**valores):
    return [valores.get(COLUMNAS[t], "") for t in TITULOS]


HISTORIAL = (
    "\n05/03/2026 18:00 ETA: 10/03/2026 BUN / LIBERACION: OK / RETIRO MERCANCIA: PENDIENTE"
    "\n01/03/2026 09:00 ETA: 10/03/2026 BUN / LIBERACION: PENDIENTE / RETIRO MERCANCIA: "
)
RESTO = "PENDIENTE\n20/02/2026 09:00 ETA: 06/03/2026 BUN / LIBERACION: PENDIENTE"


class Reporte(unittest.TestCase):
    def setUp(self):
        self.operaciones = extraer_operaciones(
            [
                ["Trazabilidad Importaciones"],
                TITULOS,
                fila(pedido="IMP 1", bl="ABCD123456789", eta=date(2026, 3, 8), comentarios=HISTORIAL),
                fila(comentarios=RESTO),
                fila(pedido="IMP 2", bl="WXYZ987654321"),
            ]
        )

    def test_une_el_comentario_desbordado_a_su_operacion(self):
        self.assertEqual([o["pedido"] for o in self.operaciones], ["IMP 1", "IMP 2"])
        historial = leer_historial(self.operaciones[0]["comentarios"])
        self.assertEqual(len(historial), 3)
        self.assertEqual(historial[1]["estado"]["RETIRO MERCANCIA"], "PENDIENTE")

    def test_la_ultima_anotacion_es_la_mas_reciente(self):
        ultima = leer_historial(self.operaciones[0]["comentarios"])[0]
        self.assertEqual(ultima["eta"], date(2026, 3, 10))
        self.assertEqual(ultima["estado"], {"LIBERACION": "OK", "RETIRO MERCANCIA": "PENDIENTE"})

    def test_solo_cuenta_cambios_reales_de_eta(self):
        cambios = cambios_de_eta(leer_historial(self.operaciones[0]["comentarios"]))
        self.assertEqual([(a, d) for _, a, d in cambios], [(date(2026, 3, 6), date(2026, 3, 10))])

    def test_avisa_si_la_columna_y_la_anotacion_difieren(self):
        self.assertIn("OJO", resumir(self.operaciones[0]))
        self.assertIn("Sin anotaciones", resumir(self.operaciones[1]))

    def test_filtra_por_bl_completo_o_por_sus_ultimos_8(self):
        for buscado in ("ABCD123456789", "abcd-1234 56789", "23456789"):
            self.assertEqual([o["pedido"] for o in filtrar_por_bl(self.operaciones, buscado)], ["IMP 1"])

    def test_un_fragmento_corto_no_coincide(self):
        self.assertEqual(filtrar_por_bl(self.operaciones, "6789"), [])

    def test_formato_cambiado_falla_con_mensaje(self):
        with self.assertRaises(ErrorReporte):
            extraer_operaciones([["otra", "cosa"]])
        with self.assertRaisesRegex(ErrorReporte, "Faltan columnas"):
            extraer_operaciones([["DOCUMENTO TRANSPORTE"]])


if __name__ == "__main__":
    unittest.main()
