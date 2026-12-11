import { useNavigate } from "@tanstack/react-router";
import { Archive, ArchiveRestore, Bell, CheckCheck, Inbox, MailOpen, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useNotificaciones, type NotificacionApi } from "@/hooks/use-notificaciones";
import { cn } from "@/lib/utils";
import { destinoDeEnlace } from "@/lib/enlaces";
import { BloqueCargando } from "@/components/ui/bloque-cargando";

function tiempoRelativo(fecha: string): string {
  const ms = Date.now() - new Date(fecha).getTime();
  const minutos = Math.floor(ms / 60_000);
  if (minutos < 1) return "ahora";
  if (minutos < 60) return `hace ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `hace ${horas} h`;
  const dias = Math.floor(horas / 24);
  return `hace ${dias} d`;
}

function AccionIcono({
  titulo,
  onClick,
  children,
}: {
  titulo: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={titulo}
      aria-label={titulo}
      onClick={onClick}
      className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-700"
    >
      {children}
    </button>
  );
}

export function NotificationBell() {
  const navigate = useNavigate();
  const [verArchivadas, setVerArchivadas] = useState(false);
  const {
    notificaciones,
    noLeidas,
    loading,
    refrescarLista,
    marcarLeida,
    marcarNoLeida,
    marcarTodasLeidas,
    archivar,
    desarchivar,
    eliminar,
  } = useNotificaciones({ archivadas: verArchivadas });

  // Al cambiar de vista (Recientes/Archivadas) la lista cambia de consulta.
  useEffect(() => {
    refrescarLista();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verArchivadas]);

  const handleClickNotificacion = (n: NotificacionApi) => {
    if (!n.leida) marcarLeida(n.id);
    if (n.enlace) navigate(destinoDeEnlace(n.enlace));
  };

  return (
    <Popover onOpenChange={(open) => open && refrescarLista()}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="relative shrink-0 p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition-colors"
          aria-label="Notificaciones"
        >
          <Bell className="h-4.5 w-4.5" />
          {noLeidas > 0 && (
            <span className="absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-700 px-1 text-xs font-bold text-white">
              {noLeidas > 9 ? "9+" : noLeidas}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2.5">
          <span className="text-xs font-bold text-slate-800">Notificaciones</span>
          {noLeidas > 0 && (
            <button
              type="button"
              onClick={marcarTodasLeidas}
              className="flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-900"
            >
              <CheckCheck className="h-3 w-3" /> Marcar todas
            </button>
          )}
        </div>
        <div className="flex gap-1 border-b border-slate-100 px-3 py-1.5">
          {[
            { archivadas: false, label: "Recientes" },
            { archivadas: true, label: "Archivadas" },
          ].map((t) => (
            <button
              key={t.label}
              type="button"
              onClick={() => setVerArchivadas(t.archivadas)}
              className={cn(
                "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                verArchivadas === t.archivadas
                  ? "bg-blue-50 text-blue-800"
                  : "text-slate-500 hover:bg-slate-100",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="max-h-96 overflow-y-auto">
          {loading && notificaciones.length === 0 && (
            <BloqueCargando className="p-6" etiqueta="Cargando..." />
          )}
          {!loading && notificaciones.length === 0 && (
            <div className="flex flex-col items-center gap-2 p-8 text-center">
              <Inbox className="h-6 w-6 text-slate-300" />
              <p className="text-xs text-slate-500">
                {verArchivadas
                  ? "No tienes notificaciones archivadas."
                  : "No tienes notificaciones."}
              </p>
            </div>
          )}
          {notificaciones.map((n) => (
            <div
              key={n.id}
              className={cn(
                "group flex w-full items-start gap-1 border-b border-slate-100 px-3 py-2.5 transition-colors hover:bg-slate-50",
                !n.leida && "bg-blue-50/60",
              )}
            >
              <button
                type="button"
                onClick={() => handleClickNotificacion(n)}
                className="flex min-w-0 flex-1 flex-col gap-0.5 text-left"
              >
                <div className="flex items-center gap-1.5">
                  {!n.leida && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-700" />}
                  <span
                    className={cn(
                      "text-xs text-slate-800",
                      !n.leida ? "font-bold" : "font-semibold",
                    )}
                  >
                    {n.titulo}
                  </span>
                </div>
                <p className="text-xs text-slate-500 line-clamp-2">{n.mensaje}</p>
                <span className="text-xs text-slate-500">
                  {n.categoria === "ACCION" && "Requiere acción · "}
                  {n.categoria === "ALERTA" && "Alerta · "}
                  {tiempoRelativo(n.createdAt)}
                </span>
              </button>
              <div className="flex shrink-0 gap-0.5 opacity-60 group-hover:opacity-100">
                {n.leida ? (
                  <AccionIcono titulo="Marcar como no leída" onClick={() => marcarNoLeida(n.id)}>
                    <MailOpen className="h-3.5 w-3.5" />
                  </AccionIcono>
                ) : (
                  <AccionIcono titulo="Marcar como leída" onClick={() => marcarLeida(n.id)}>
                    <CheckCheck className="h-3.5 w-3.5" />
                  </AccionIcono>
                )}
                {verArchivadas ? (
                  <AccionIcono titulo="Desarchivar" onClick={() => desarchivar(n.id)}>
                    <ArchiveRestore className="h-3.5 w-3.5" />
                  </AccionIcono>
                ) : (
                  <AccionIcono titulo="Archivar" onClick={() => archivar(n.id)}>
                    <Archive className="h-3.5 w-3.5" />
                  </AccionIcono>
                )}
                <AccionIcono titulo="Eliminar" onClick={() => eliminar(n.id)}>
                  <Trash2 className="h-3.5 w-3.5" />
                </AccionIcono>
              </div>
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
