import { CheckCircle2, ShieldCheck, ShieldOff } from "lucide-react";
import QRCode from "qrcode";
import { useCallback, useEffect, useState } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fetchAuth } from "@/lib/session";
import { useSession } from "@/lib/session-context";

type Estado = { activo: boolean; pendiente: boolean };
type Configuracion = { secreto: string; uri: string };

const soloDigitos = (valor: string) => valor.replace(/\D/g, "").slice(0, 6);

/** Verificación en dos pasos (TOTP) del propio usuario: activar con QR y desactivar. */
export function SegundoFactorCard() {
  const { logout } = useSession();
  const [estado, setEstado] = useState<Estado | null>(null);
  const [configuracion, setConfiguracion] = useState<Configuracion | null>(null);
  const [qr, setQr] = useState("");
  const [codigo, setCodigo] = useState("");
  const [password, setPassword] = useState("");
  const [desactivando, setDesactivando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  const cargarEstado = useCallback(async () => {
    try {
      setEstado(await fetchAuth("/auth/mfa/estado"));
    } catch {
      setEstado(null);
    }
  }, []);

  useEffect(() => {
    void cargarEstado();
  }, [cargarEstado]);

  useEffect(() => {
    if (!configuracion) {
      setQr("");
      return;
    }
    let cancelado = false;
    QRCode.toDataURL(configuracion.uri, { margin: 1, width: 192 }).then((url) => {
      if (!cancelado) setQr(url);
    });
    return () => {
      cancelado = true;
    };
  }, [configuracion]);

  const ejecutar = async (accion: () => Promise<void>, mensajeError: string) => {
    setError("");
    setAviso("");
    setOcupado(true);
    try {
      await accion();
    } catch (err) {
      setError(err instanceof Error ? err.message : mensajeError);
    } finally {
      setOcupado(false);
    }
  };

  const iniciarConfiguracion = () =>
    ejecutar(async () => {
      setConfiguracion(await fetchAuth("/auth/mfa/configurar", { method: "POST" }));
      setCodigo("");
    }, "No se pudo iniciar la configuración.");

  const activar = (e: React.FormEvent) => {
    e.preventDefault();
    return ejecutar(async () => {
      await fetchAuth("/auth/mfa/activar", { method: "POST", body: JSON.stringify({ codigo }) });
      setConfiguracion(null);
      setCodigo("");
      setAviso(
        "Verificación en dos pasos activada. Desde ahora te pediremos un código al iniciar sesión.",
      );
      await cargarEstado();
    }, "No se pudo activar.");
  };

  const desactivar = (e: React.FormEvent) => {
    e.preventDefault();
    return ejecutar(async () => {
      await fetchAuth("/auth/mfa/desactivar", {
        method: "POST",
        body: JSON.stringify({ password, codigo }),
      });
      // El servidor cierra todas las sesiones al desactivar: se sale de forma limpia.
      logout();
    }, "No se pudo desactivar.");
  };

  return (
    <div className="panel bg-white border-slate-200 rounded-lg overflow-hidden shadow-2xs">
      <div className="p-4 border-b border-slate-200 bg-slate-50/80 flex items-center gap-2">
        <ShieldCheck className="h-4 w-4 text-slate-500" />
        <h3 className="text-sm font-bold text-slate-900">Verificación en dos pasos</h3>
        {estado?.activo && (
          <Badge className="ml-auto bg-estado-success-bg text-estado-success-fg hover:bg-emerald-100">
            Activada
          </Badge>
        )}
      </div>

      <div className="p-6 space-y-4 max-w-md">
        <p className="text-xs text-slate-500">
          Además de tu contraseña, al iniciar sesión te pediremos un código de 6 dígitos de una app
          autenticadora (Google Authenticator, Microsoft Authenticator, Authy, 1Password…).
        </p>

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {aviso && (
          <Alert>
            <CheckCircle2 className="h-4 w-4" />
            <AlertDescription>{aviso}</AlertDescription>
          </Alert>
        )}

        {estado && !estado.activo && !configuracion && (
          <Button
            size="sm"
            onClick={iniciarConfiguracion}
            disabled={ocupado}
            className="gap-2 font-bold"
          >
            <ShieldCheck className="h-4 w-4" /> Activar verificación en dos pasos
          </Button>
        )}

        {configuracion && (
          <form onSubmit={activar} className="space-y-4">
            <p className="text-xs text-slate-600">
              1. Escanea este código QR con tu app autenticadora.
            </p>
            {qr && (
              <img
                src={qr}
                alt="Código QR para la app autenticadora"
                className="h-48 w-48 border"
              />
            )}
            <p className="text-xs text-slate-600">
              ¿No puedes escanearlo? Escribe esta clave manualmente:
              <span className="mt-1 block break-all font-mono text-sm font-semibold text-slate-900">
                {configuracion.secreto}
              </span>
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="mfa-codigo-activar" className="text-xs font-semibold text-slate-700">
                2. Escribe el código de 6 dígitos que muestra la app
              </Label>
              <Input
                id="mfa-codigo-activar"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000000"
                value={codigo}
                onChange={(e) => setCodigo(soloDigitos(e.target.value))}
                className="tracking-[0.4em] text-center font-semibold"
              />
            </div>
            <div className="flex gap-2">
              <Button
                type="submit"
                size="sm"
                disabled={ocupado || codigo.length !== 6}
                className="font-bold"
              >
                Confirmar y activar
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setConfiguracion(null)}
              >
                Cancelar
              </Button>
            </div>
          </form>
        )}

        {estado?.activo && !desactivando && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setError("");
              setAviso("");
              setCodigo("");
              setDesactivando(true);
            }}
            className="gap-2 font-bold"
          >
            <ShieldOff className="h-4 w-4" /> Desactivar
          </Button>
        )}

        {estado?.activo && desactivando && (
          <form onSubmit={desactivar} className="space-y-3">
            <p className="text-xs text-slate-600">
              Para desactivarla confirma tu contraseña y un código actual. Se cerrarán todas tus
              sesiones.
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="mfa-password" className="text-xs font-semibold text-slate-700">
                Contraseña
              </Label>
              <Input
                id="mfa-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label
                htmlFor="mfa-codigo-desactivar"
                className="text-xs font-semibold text-slate-700"
              >
                Código de la app
              </Label>
              <Input
                id="mfa-codigo-desactivar"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000000"
                value={codigo}
                onChange={(e) => setCodigo(soloDigitos(e.target.value))}
                className="tracking-[0.4em] text-center font-semibold"
              />
            </div>
            <div className="flex gap-2">
              <Button
                type="submit"
                size="sm"
                variant="destructive"
                disabled={ocupado || !password || codigo.length !== 6}
                className="font-bold"
              >
                Desactivar
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setDesactivando(false)}
              >
                Cancelar
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
