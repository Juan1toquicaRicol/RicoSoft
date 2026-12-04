import { useEffect, useId, useRef, useState } from "react";

import { Input } from "@/components/ui/input";
import { useSugerenciasBandeja } from "@/hooks/use-comercial";
import { cn } from "@/lib/utils";

/**
 * Campo de texto con desplegable de sugerencias por similitud de escritura (tolera
 * tildes, mayúsculas y errores de digitación). Elegir una sugerencia rellena el campo;
 * escribir libremente también sirve como filtro. Teclado: ↑/↓ recorren, Enter elige,
 * Esc cierra.
 */
export function CampoSugerencias({
  id,
  campo,
  tipo,
  value,
  onChange,
  placeholder,
}: {
  id: string;
  campo: "cliente" | "vendedor";
  tipo: "todos" | "proforma" | "pedido";
  value: string;
  onChange: (valor: string) => void;
  placeholder?: string;
}) {
  const listaId = useId();
  const [abierto, setAbierto] = useState(false);
  const [activa, setActiva] = useState(-1);
  // Tras elegir una sugerencia el desplegable no debe reabrirse con el texto ya completo.
  const elegida = useRef<string | null>(null);
  const sugerencias = useSugerenciasBandeja(campo, tipo, value);

  const visibles = abierto && value.trim() !== "" && value !== elegida.current ? sugerencias : [];

  useEffect(() => {
    setActiva(-1);
  }, [sugerencias]);

  const elegir = (texto: string) => {
    elegida.current = texto;
    onChange(texto);
    setAbierto(false);
  };

  return (
    <div className="relative">
      <Input
        id={id}
        role="combobox"
        aria-expanded={visibles.length > 0}
        aria-controls={listaId}
        aria-autocomplete="list"
        aria-activedescendant={activa >= 0 ? `${listaId}-${activa}` : undefined}
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        onChange={(e) => {
          elegida.current = null;
          setAbierto(true);
          onChange(e.target.value);
        }}
        onFocus={() => setAbierto(true)}
        onBlur={() => setAbierto(false)}
        onKeyDown={(e) => {
          if (visibles.length === 0) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActiva((i) => (i + 1) % visibles.length);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActiva((i) => (i <= 0 ? visibles.length - 1 : i - 1));
          } else if (e.key === "Enter" && activa >= 0) {
            e.preventDefault();
            elegir(visibles[activa]);
          } else if (e.key === "Escape") {
            e.stopPropagation();
            setAbierto(false);
          }
        }}
      />
      {visibles.length > 0 && (
        <ul
          id={listaId}
          role="listbox"
          className="absolute left-0 right-0 top-full z-[60] mt-1 max-h-48 overflow-y-auto rounded-md border border-slate-200 bg-white py-1 text-xs shadow-md"
        >
          {visibles.map((s, i) => (
            <li
              key={s}
              id={`${listaId}-${i}`}
              role="option"
              aria-selected={i === activa}
              // mouseDown (no click): se ejecuta antes del blur del campo, que cerraría la lista.
              onMouseDown={(e) => {
                e.preventDefault();
                elegir(s);
              }}
              className={cn(
                "cursor-pointer truncate px-3 py-1.5 text-slate-800",
                i === activa ? "bg-blue-50 text-blue-800" : "hover:bg-slate-100",
              )}
            >
              {s}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
