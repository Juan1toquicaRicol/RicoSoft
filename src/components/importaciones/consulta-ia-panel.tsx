import { Loader2, RotateCcw, SendHorizontal, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { fetchAuth } from "@/lib/session";
import { cn } from "@/lib/utils";
import {
  formatearRespuesta,
  historialParaEnviar,
  MAX_CARACTERES_PREGUNTA,
  PREGUNTAS_SUGERIDAS,
  preguntaValida,
  type MensajeConsultaIa,
} from "./consulta-ia";

function Respuesta({ texto }: { texto: string }) {
  const bloques = formatearRespuesta(texto);
  return (
    <div className="space-y-1.5">
      {bloques.map((b, i) => {
        const contenido = b.partes.map((p, j) =>
          p.negrita ? (
            <strong key={j} className="font-semibold">
              {p.texto}
            </strong>
          ) : (
            <span key={j}>{p.texto}</span>
          ),
        );
        return b.tipo === "item" ? (
          <p key={i} className="flex gap-2 pl-1">
            <span aria-hidden className="text-slate-500">
              •
            </span>
            <span className="min-w-0 flex-1">{contenido}</span>
          </p>
        ) : (
          <p key={i}>{contenido}</p>
        );
      })}
    </div>
  );
}

/** Conversación con Gemini sobre esta importación. Solo lectura: no cambia ningún dato. */
export function ConsultaIaImportacion({ ordenId }: { ordenId: string }) {
  const [mensajes, setMensajes] = useState<MensajeConsultaIa[]>([]);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const finRef = useRef<HTMLDivElement>(null);
  const contadorId = useRef(0);
  // crypto.randomUUID solo existe en contextos seguros (https/localhost); un contador basta para las claves.
  const siguienteId = () => String((contadorId.current += 1));

  useEffect(() => {
    finRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [mensajes, enviando]);

  const preguntar = async (pregunta: string) => {
    if (enviando || !preguntaValida(pregunta)) return;
    const previos = historialParaEnviar(mensajes);
    setMensajes((m) => [...m, { id: siguienteId(), rol: "usuario", texto: pregunta.trim() }]);
    setTexto("");
    setEnviando(true);
    try {
      const r = (await fetchAuth(`/importaciones/${ordenId}/consulta-ia`, {
        method: "POST",
        body: JSON.stringify({ pregunta: pregunta.trim(), historial: previos }),
      })) as { respuesta: string };
      setMensajes((m) => [...m, { id: siguienteId(), rol: "ia", texto: r.respuesta }]);
    } catch (err: unknown) {
      setMensajes((m) => [
        ...m,
        {
          id: siguienteId(),
          rol: "ia",
          error: true,
          texto: err instanceof Error ? err.message : "No se pudo consultar a la IA.",
        },
      ]);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div
      className="panel overflow-hidden rounded-lg border-slate-200 bg-white shadow-2xs"
      data-testid="consulta-ia"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 bg-slate-50/80 p-4">
        <div>
          <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            Consulta de IA
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Pregunta lo que quieras sobre lo ocurrido con esta importación. Responde con el
            historial, embarques, pagos, novedades y documentos de la orden.
          </p>
        </div>
        {mensajes.length > 0 && (
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="h-7 text-xs"
            disabled={enviando}
            onClick={() => setMensajes([])}
          >
            <RotateCcw className="mr-1 h-3 w-3" />
            Nueva conversación
          </Button>
        )}
      </div>

      <div className="max-h-[28rem] min-h-[14rem] space-y-3 overflow-y-auto p-4">
        {mensajes.length === 0 && !enviando ? (
          <div className="space-y-2">
            <p className="text-xs text-slate-500">Prueba con una de estas preguntas:</p>
            <div className="flex flex-wrap gap-2">
              {PREGUNTAS_SUGERIDAS.map((p) => (
                <button
                  key={p}
                  type="button"
                  className="rounded-full border border-slate-300 bg-white px-3 py-1 text-left text-xs text-slate-700 hover:bg-slate-50"
                  onClick={() => preguntar(p)}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        ) : (
          mensajes.map((m) => (
            <div
              key={m.id}
              className={cn("flex", m.rol === "usuario" ? "justify-end" : "justify-start")}
            >
              <div
                className={cn(
                  "max-w-[85%] rounded-lg px-3 py-2 text-xs leading-relaxed",
                  m.rol === "usuario"
                    ? "bg-slate-900 text-white"
                    : m.error
                      ? "border border-estado-danger-border bg-estado-danger-bg text-estado-danger-fg"
                      : "border border-slate-200 bg-slate-50 text-slate-800",
                )}
              >
                {m.rol === "ia" && !m.error ? <Respuesta texto={m.texto} /> : <p>{m.texto}</p>}
              </div>
            </div>
          ))
        )}
        {enviando && (
          <div className="flex items-center gap-2 text-xs text-slate-500" role="status">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            Consultando los datos de la importación…
          </div>
        )}
        <div ref={finRef} />
      </div>

      <form
        className="space-y-2 border-t border-slate-200 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void preguntar(texto);
        }}
      >
        <div className="flex items-end gap-2">
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void preguntar(texto);
              }
            }}
            maxLength={MAX_CARACTERES_PREGUNTA}
            rows={2}
            disabled={enviando}
            placeholder="Escribe tu pregunta… (Enter envía, Shift+Enter agrega una línea)"
            aria-label="Pregunta sobre la importación"
            className="min-h-[2.75rem] flex-1 resize-y rounded-md border border-slate-300 bg-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-slate-400 disabled:opacity-60"
          />
          <Button type="submit" size="sm" disabled={enviando || !preguntaValida(texto)}>
            <SendHorizontal className="mr-1 h-3.5 w-3.5" />
            Preguntar
          </Button>
        </div>
        <p className="text-xs text-slate-500">
          Se envía a Google (Gemini) un resumen en texto de esta orden y tu pregunta; no se envían
          los archivos. La IA puede equivocarse: verifica en los documentos y el historial. No
          guarda tus preguntas.
        </p>
      </form>
    </div>
  );
}
