/**
 * Administra los terceros que NO entran a la copia de trabajo de la cartera de
 * clientes (Créditos > Conciliación bancaria), p. ej. empresas del grupo cuya
 * cartera no se concilia ahí. Aplica en la PRÓXIMA sincronización.
 *
 * SIESA se consulta solo para leer el tercero por NIT (solo lectura). Lo único
 * que se escribe es la tabla CarteraConciliacionTerceroExcluido de RicoSoft y
 * un registro de auditoría.
 *
 * Uso:
 *   npx tsx scripts/excluir-tercero-cartera-conciliacion.ts --tenant=ricol --nit=901411539 --motivo="Empresa del grupo"
 *   npx tsx scripts/excluir-tercero-cartera-conciliacion.ts --tenant=ricol --nit=901411539 --motivo="..." --todos   (si el NIT tiene varios terceros)
 *   npx tsx scripts/excluir-tercero-cartera-conciliacion.ts --tenant=ricol --nit=901411539 --quitar
 *   npx tsx scripts/excluir-tercero-cartera-conciliacion.ts --tenant=ricol --listar
 *
 * --tenant acepta el subdomain del tenant. La compañía de SIESA sale del
 * tenant (siesaCiaId), nunca de un argumento.
 */
import "dotenv/config";
import { prisma } from "../src/config/prisma";
import { cerrarSiesaPool, getSiesaPool } from "../src/config/siesa";

function leerArgumento(nombre: string): string | undefined {
  const prefijo = `--${nombre}=`;
  const arg = process.argv.find((a) => a.startsWith(prefijo));
  return arg?.slice(prefijo.length);
}

async function main() {
  const subdomain = leerArgumento("tenant")?.trim().toLowerCase();
  const nit = leerArgumento("nit")?.trim();
  const motivo = leerArgumento("motivo")?.trim();
  const quitar = process.argv.includes("--quitar");
  const listar = process.argv.includes("--listar");

  if (!subdomain || (!listar && !nit)) {
    throw new Error(
      'Uso: --tenant=<subdomain> --nit=<NIT> --motivo="..." | --quitar | --listar (ver cabecera del script).',
    );
  }

  const tenant = await prisma.tenant.findUnique({ where: { subdomain } });
  if (!tenant) throw new Error(`No existe ningún tenant con subdomain "${subdomain}".`);

  if (listar) {
    const filas = await prisma.carteraConciliacionTerceroExcluido.findMany({
      where: { tenantId: tenant.id },
      orderBy: { createdAt: "asc" },
    });
    console.log(`${tenant.nombre}: ${filas.length} tercero(s) excluido(s).`);
    for (const f of filas) {
      console.log(
        ` - ${f.terceroNit ?? "?"} ${f.terceroNombre ?? ""} (rowid ${f.terceroRowId}) — ${f.motivo}`,
      );
    }
    return;
  }

  if (!tenant.siesaCiaId) {
    throw new Error(
      `El tenant "${subdomain}" no tiene compañía de SIESA (siesaCiaId) configurada.`,
    );
  }
  if (!quitar && !motivo) throw new Error("Falta --motivo=... para excluir un tercero.");

  // SOLO LECTURA en SIESA: identificar el tercero por NIT.
  const pool = await getSiesaPool();
  const { recordset } = await pool.request().input("nit", nit).input("ciaId", tenant.siesaCiaId)
    .query<{ rowid: number; nit: string; razonSocial: string | null }>(`
      SELECT t.f200_rowid AS rowid, t.f200_nit AS nit, t.f200_razon_social AS razonSocial
      FROM t200_mm_terceros t
      WHERE t.f200_nit = @nit
        AND EXISTS (
          SELECT 1 FROM t201_mm_clientes c
          WHERE c.f201_rowid_tercero = t.f200_rowid AND c.f201_id_cia = @ciaId
        )
    `);

  if (recordset.length === 0) {
    throw new Error(
      `No hay un tercero cliente con NIT ${nit} en la compañía ${tenant.siesaCiaId}.`,
    );
  }
  // Un NIT puede corresponder a más de un tercero en SIESA (verificado: el NIT
  // no basta como identidad técnica). Sin --todos se rechaza; con --todos se
  // actúa sobre TODOS los terceros de ese NIT, que es la empresa completa.
  const todos = process.argv.includes("--todos");
  if (recordset.length > 1 && !todos) {
    const lista = recordset.map((r) => `rowid ${r.rowid} (${r.razonSocial})`).join(", ");
    throw new Error(
      `El NIT ${nit} es ambiguo (${recordset.length} terceros): ${lista}. No se modificó nada. ` +
        "Repite con --todos para actuar sobre todos ellos.",
    );
  }

  for (const tercero of recordset) {
    const terceroNit = tercero.nit.trim();
    const terceroNombre = tercero.razonSocial?.trim() ?? null;

    if (quitar) {
      const { count } = await prisma.carteraConciliacionTerceroExcluido.deleteMany({
        where: { tenantId: tenant.id, terceroRowId: tercero.rowid },
      });
      if (count > 0) {
        await prisma.auditoria.create({
          data: {
            tenantId: tenant.id,
            accion: "CARTERA_TERCERO_EXCLUSION_QUITADA",
            detalle: `Script: se quitó la exclusión de ${terceroNombre ?? terceroNit} (NIT ${terceroNit}, rowid ${tercero.rowid}) de la copia de cartera de conciliación.`,
            entidadTipo: "CarteraConciliacionTerceroExcluido",
            datosAnteriores: JSON.stringify({ terceroRowId: tercero.rowid, terceroNit }),
          },
        });
      }
      console.log(
        count > 0
          ? `✅ ${terceroNombre} (NIT ${terceroNit}, rowid ${tercero.rowid}) ya no está excluido; volverá a entrar en la próxima sincronización.`
          : `ℹ️ ${terceroNombre} (NIT ${terceroNit}, rowid ${tercero.rowid}) no estaba excluido; no se cambió nada.`,
      );
      continue;
    }

    const yaExiste = await prisma.carteraConciliacionTerceroExcluido.findUnique({
      where: { tenantId_terceroRowId: { tenantId: tenant.id, terceroRowId: tercero.rowid } },
    });
    if (yaExiste) {
      console.log(
        `ℹ️ ${terceroNombre} (NIT ${terceroNit}, rowid ${tercero.rowid}) ya estaba excluido; no se cambió nada.`,
      );
      continue;
    }

    await prisma.$transaction([
      prisma.carteraConciliacionTerceroExcluido.create({
        data: {
          tenantId: tenant.id,
          terceroRowId: tercero.rowid,
          terceroNit,
          terceroNombre,
          motivo: motivo!.slice(0, 255),
        },
      }),
      prisma.auditoria.create({
        data: {
          tenantId: tenant.id,
          accion: "CARTERA_TERCERO_EXCLUIDO",
          detalle: `Script: se excluyó a ${terceroNombre ?? terceroNit} (NIT ${terceroNit}, rowid ${tercero.rowid}) de la copia de cartera de conciliación. Motivo: ${motivo}`,
          entidadTipo: "CarteraConciliacionTerceroExcluido",
          datosNuevos: JSON.stringify({ terceroRowId: tercero.rowid, terceroNit, motivo }),
        },
      }),
    ]);
    console.log(
      `✅ ${terceroNombre} (NIT ${terceroNit}, rowid ${tercero.rowid}) excluido de la copia de cartera. Aplica en la próxima sincronización.`,
    );
  }
}

main()
  .catch((e) => {
    console.error("Error:", e.message ?? e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await cerrarSiesaPool().catch(() => undefined);
    await prisma.$disconnect();
  });
