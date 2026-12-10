// El import real es a lib/pdf-parse.js (ver comentario en pdf-text.ts) — el
// paquete @types/pdf-parse solo declara el módulo raíz "pdf-parse", así que
// reexportamos su misma forma para el subpath.
declare module "pdf-parse/lib/pdf-parse.js" {
  import pdfParse from "pdf-parse";
  export default pdfParse;
}

// Solo lo que usa pdf-sin-avisos.ts del worker de pdf.js.
declare module "pdf-parse/lib/pdf.js/v1.10.100/build/pdf.worker.js" {
  const pdfWorker: {
    WorkerMessageHandler: {
      setup(
        handler: {
          on(accion: string, manejador: (datos: { verbosity: number }) => void): void;
        },
        port: null,
      ): void;
    };
  };
  export default pdfWorker;
}
