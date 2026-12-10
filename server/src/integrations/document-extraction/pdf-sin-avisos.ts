// Silencia los avisos del pdf.js que trae pdf-parse@1 (p. ej. "Warning: TT:
// undefined function: 32", por fuentes TrueType defectuosas dentro del PDF).
// No afectan el texto extraído y llenaban la consola. Los errores de lectura
// no cambian: se siguen lanzando al llamador.
//
// pdf-parse no expone esta opción, y en modo "fake worker" pdf.js nunca envía
// el mensaje `configure` que fija la verbosidad: se le entrega aquí
// directamente al worker. Importar este módulo basta.
import pdfWorker from "pdf-parse/lib/pdf.js/v1.10.100/build/pdf.worker.js";

const SOLO_ERRORES = 0;

pdfWorker.WorkerMessageHandler.setup(
  {
    on: (accion, manejador) => {
      if (accion === "configure") manejador({ verbosity: SOLO_ERRORES });
    },
  },
  null,
);
