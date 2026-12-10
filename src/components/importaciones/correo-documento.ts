/** Correo completo (solo texto) de un documento que llegó por correo; lo entrega el servidor bajo demanda. */
export interface CorreoDocumento {
  asunto: string;
  de: string;
  para: string[];
  fecha: string;
  texto: string;
  truncado: boolean;
  adjuntos: { nombre: string; mime: string; tamano: number }[];
}

/** "17.040 B" → "16,6 KB" / "1,2 MB". */
export function formatoTamano(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toLocaleString("es-CO", { maximumFractionDigits: 1 })} KB`;
  return `${(kb / 1024).toLocaleString("es-CO", { maximumFractionDigits: 1 })} MB`;
}

export function fechaHoraCorreo(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" });
}
