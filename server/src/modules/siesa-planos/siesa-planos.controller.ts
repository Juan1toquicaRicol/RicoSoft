import { Response } from "express";
import { z } from "zod";
import { prisma } from "../../config/prisma";
import { AuthenticatedRequest } from "../../middleware/auth.middleware";
import { generarChequePosfechado } from "./cheque-posfechado";
import { ErrorPlano } from "./motor";
import { buscarClientes, facturasAbiertas, listarBancosYCajas } from "./siesa-planos.datos";

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida.");
const valor = z.number().positive("Los valores deben ser mayores que cero.").max(999_999_999_999);

export const chequePosfechadoSchema = z.object({
  terceroRowId: z.number().int().positive(),
  fecha,
  co: z.string().trim().min(1, "Elige la caja.").max(3),
  caja: z.string().trim().min(1, "Elige la caja.").max(3),
  referencia: z.string().max(20, "La referencia admite máximo 20 caracteres.").optional(),
  notas: z.string().max(255, "Las notas admiten máximo 255 caracteres.").optional(),
  cheques: z
    .array(
      z.object({
        banco: z.string().trim().min(1, "Elige el banco de cada cheque.").max(10),
        numero: z
          .string()
          .trim()
          .regex(/^\d{1,8}$/, "El número de cheque son máximo 8 dígitos."),
        cuenta: z.string().trim().min(1, "Falta el número de cuenta de un cheque.").max(25),
        valor,
        fechaConsignacion: fecha,
      }),
    )
    .min(1, "Agrega al menos un cheque.")
    .max(50),
  facturas: z
    .array(z.object({ rowid: z.number().int().positive(), valor }))
    .min(1, "Marca al menos una factura.")
    .max(200),
});

/** La compañía de Siesa sale siempre del tenant autenticado, nunca del cliente. */
async function ciaDelTenant(req: AuthenticatedRequest, res: Response): Promise<number | null> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: req.user!.tenantId },
    select: { siesaCiaId: true },
  });
  if (!tenant?.siesaCiaId) {
    res.status(409).json({ message: "Esta empresa no tiene una compañía de Siesa configurada." });
    return null;
  }
  return tenant.siesaCiaId;
}

function fallo(res: Response, error: unknown, contexto: string) {
  if (error instanceof ErrorPlano) return res.status(422).json({ message: error.message });
  console.error(`Error al ${contexto}:`, error);
  return res.status(503).json({ message: "No fue posible consultar Siesa. Intenta de nuevo." });
}

export async function opcionesPlano(req: AuthenticatedRequest, res: Response) {
  try {
    const cia = await ciaDelTenant(req, res);
    if (cia === null) return;
    return res.json(await listarBancosYCajas(cia));
  } catch (error) {
    return fallo(res, error, "leer bancos y cajas");
  }
}

export async function buscarClientesPlano(req: AuthenticatedRequest, res: Response) {
  try {
    const texto = String(req.query.q ?? "").trim();
    if (texto.length < 3) return res.json([]);
    const cia = await ciaDelTenant(req, res);
    if (cia === null) return;
    return res.json(await buscarClientes(cia, texto.slice(0, 60)));
  } catch (error) {
    return fallo(res, error, "buscar clientes");
  }
}

export async function facturasClientePlano(req: AuthenticatedRequest, res: Response) {
  try {
    const rowid = Number(req.params.terceroRowId);
    if (!Number.isInteger(rowid) || rowid <= 0) {
      return res.status(400).json({ message: "Cliente no válido." });
    }
    const cia = await ciaDelTenant(req, res);
    if (cia === null) return;
    return res.json(await facturasAbiertas(cia, rowid));
  } catch (error) {
    return fallo(res, error, "leer las facturas del cliente");
  }
}

export async function generarPlanoCheque(req: AuthenticatedRequest, res: Response) {
  try {
    const datos = req.body as z.infer<typeof chequePosfechadoSchema>;
    const cia = await ciaDelTenant(req, res);
    if (cia === null) return;

    // Los datos de cada factura salen de Siesa, no del navegador.
    const abiertas = await facturasAbiertas(cia, datos.terceroRowId);
    const pedidas = new Map(datos.facturas.map((f) => [f.rowid, f.valor]));
    if (pedidas.size !== datos.facturas.length) {
      throw new ErrorPlano("Hay una factura repetida.");
    }
    // Se conserva el orden de Siesa: primero la que vence antes.
    const elegidas = abiertas.filter((f) => pedidas.has(f.rowid));
    if (elegidas.length !== pedidas.size) {
      throw new ErrorPlano(
        "Alguna factura ya no tiene saldo en Siesa. Vuelve a cargar las facturas del cliente.",
      );
    }
    for (const f of elegidas) {
      if (Math.round(pedidas.get(f.rowid)! * 100) > Math.round(f.saldo * 100)) {
        throw new ErrorPlano(
          `La factura ${f.tipoDocto}-${f.consecutivo} tiene saldo de ${f.saldo.toLocaleString("es-CO")}; no se le puede aplicar más.`,
        );
      }
    }
    const cobrador = elegidas[0].vendedor;
    if (!cobrador) {
      throw new ErrorPlano(
        "El cliente no tiene vendedor asignado en Siesa y el cobrador es obligatorio.",
      );
    }

    const plano = generarChequePosfechado({
      cia,
      co: datos.co,
      caja: datos.caja,
      fecha: datos.fecha,
      tercero: elegidas[0].tercero,
      cobrador,
      referencia: datos.referencia,
      notas: datos.notas,
      cheques: datos.cheques,
      facturas: elegidas.map((f) => ({
        auxiliar: f.auxiliar,
        co: f.co,
        un: f.un,
        sucursal: f.sucursal,
        tipoDocto: f.tipoDocto,
        consecutivo: f.consecutivo,
        cuota: f.cuota,
        valor: pedidas.get(f.rowid)!,
      })),
    });

    await prisma.auditoria.create({
      data: {
        tenantId: req.user!.tenantId,
        usuarioId: req.user!.id,
        accion: "SIESA_PLANO_CHEQUE_GENERADO",
        detalle: `${req.user!.nombre} generó el plano de ${datos.cheques.length} cheque(s) posfechado(s) de "${elegidas[0].terceroNombre}" por ${plano.total.toLocaleString("es-CO")}.`,
      },
    });

    return res.json({
      nombreArchivo: `CH-POSFECHADO_${elegidas[0].tercero}_${datos.fecha.replace(/-/g, "")}.txt`,
      contenido: plano.contenido,
      lineas: plano.lineas,
      total: plano.total,
      cobrador,
      aplicaciones: plano.aplicaciones.map((a) => ({
        cheque: a.cheque,
        factura: `${a.factura.tipoDocto}-${a.factura.consecutivo}`,
        cuota: a.factura.cuota,
        valor: a.valor,
      })),
    });
  } catch (error) {
    return fallo(res, error, "generar el plano de cheques posfechados");
  }
}
