/**
 * Simulacro de las alertas de importaciones: calcula qué avisos se enviarían
 * HOY (o en la fecha indicada) y a quién, SIN enviar correos ni crear
 * notificaciones. Uso:
 *   npx tsx scripts/importaciones-alertas-simulacro.ts [YYYY-MM-DD] [--aplicar]
 * Con --aplicar ejecuta el ciclo real con un proveedor de correo SIMULADO: crea
 * las notificaciones en la app (en la base configurada) pero no envía correos.
 */
import { prisma } from "../src/config/prisma";
import {
  ProveedorCorreoSimulado,
  ejecutarCicloAlertasImportaciones,
} from "../src/modules/importaciones/importaciones-alertas";

(async () => {
  const arg = process.argv.slice(2).find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a));
  const aplicar = process.argv.includes("--aplicar");
  const hoy = arg ? new Date(`${arg}T12:00:00Z`) : new Date();
  const correo = new ProveedorCorreoSimulado();
  const r = await ejecutarCicloAlertasImportaciones({
    hoy,
    soloSimular: !aplicar,
    proveedorCorreo: correo,
  });
  if (aplicar)
    console.log(
      `APLICADO: ${r.notificaciones} notificación(es) en la app; correos simulados: ${correo.enviados.map((c) => c.para).join(", ") || "ninguno"}`,
    );
  const usuarios = await prisma.user.findMany({
    where: { id: { in: [...new Set(r.alertas.flatMap((a) => a.destinatarios))] } },
    select: { id: true, nombre: true, email: true },
  });
  const nombre = (id: string) => usuarios.find((u) => u.id === id)?.email ?? id;
  console.log(
    `Fecha simulada: ${hoy.toISOString().slice(0, 10)} · lotes en camino evaluados: ${r.lotesEvaluados}`,
  );
  if (r.alertas.length === 0)
    console.log("Sin alertas para esa fecha (o la empresa no tiene destinatarios configurados).");
  for (const a of r.alertas)
    console.log(
      `- lote ${a.loteId} · ${a.tipo} → ${a.destinatarios.map(nombre).join(", ")} (nuevas para: ${a.nuevaParaUsuarios.map(nombre).join(", ") || "nadie, ya avisado"})`,
    );
  process.exit(0);
})();
