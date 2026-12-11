import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ComponentType, ReactNode } from "react";

const m = vi.hoisted(() => ({ orden: null as unknown, conPermisos: true }));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opciones: Record<string, unknown>) => ({
    ...opciones,
    useParams: () => ({ id: "o-1" }),
  }),
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
  useLocation: () => false,
  useNavigate: () => () => undefined,
  redirect: () => undefined,
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({
    title,
    actions,
    children,
  }: {
    title: string;
    actions?: ReactNode;
    children: ReactNode;
  }) => (
    <main>
      <h1>{title}</h1>
      {actions}
      {children}
    </main>
  ),
}));
// Todas las pestañas a la vez: el render estático solo mostraría la activa.
vi.mock("@/components/ui/tabs", () => {
  const Caja = ({ children }: { children: ReactNode }) => <div>{children}</div>;
  return { Tabs: Caja, TabsList: Caja, TabsTrigger: Caja, TabsContent: Caja };
});
vi.mock("@/lib/session-context", () => ({
  useSession: () => ({ user: { id: "u-1", tenantId: "t-1", nombre: "Ana", permisos: [] } }),
}));
vi.mock("@/lib/session", async (original) => ({
  ...(await original<typeof import("@/lib/session")>()),
  hasPermission: () => m.conPermisos,
}));
vi.mock("@/hooks/use-importaciones", async (original) => ({
  ...(await original<typeof import("@/hooks/use-importaciones")>()),
  usePollingOrdenCompraIntl: () => undefined,
  useOrdenCompraIntl: () =>
    new Proxy(
      { orden: m.orden, loading: false, error: null },
      { get: (t, k) => (k in t ? t[k as keyof typeof t] : async () => undefined) },
    ),
}));

import { Route } from "@/routes/importaciones.$id";

const lote = {
  id: "l-1",
  ordenCompraId: "o-1",
  blAwb: "MAEU100GX21391",
  contenedor: "MSKU1234567",
  precinto: null,
  puertoOrigen: "Shanghai",
  puertoDestino: "Cartagena",
  naviera: "Maersk",
  forwarder: "Agente Uno",
  booking: "BK-77",
  fechaEmbarque: "2026-11-01T00:00:00.000Z",
  fechaLlegadaEstimada: "2026-12-20T00:00:00.000Z",
  fechaLlegadaReal: null,
  estado: "En tránsito",
  buque: { nombre: "Buque Prueba", imo: "9999999", mmsi: null },
  tracking: {
    estado: "ACTIVO",
    etaActual: "2026-12-23T00:00:00.000Z",
    variacionEtaDias: 3,
    posicion: null,
  },
  contenedores: [{ id: "c-1", numero: "MSKU1234567", ultimoEvento: "DEPARTED", eventos: [] }],
  hitos: [],
  documentos: [
    {
      id: "dl-1",
      tipo: "B/L o AWB",
      nombreOriginal: "bl-prueba.pdf",
      mime: "application/pdf",
      tamano: 1000,
      createdAt: "2026-11-02T00:00:00.000Z",
    },
  ],
  expediente: {
    id: "e-1",
    numeroDIM: "DIM-123",
    fechaDIM: null,
    certificadoOrigenTlc: null,
    fechaLevante: null,
    estado: "En trámite",
    documentos: {
      dim: { nombre: "dim.pdf", mime: null, tamano: null },
      facturaComercial: null,
      certificadoOrigen: null,
    },
    vistosBuenos: [],
  },
  costeos: [
    {
      id: "co-1",
      itemId: "i-1",
      costoTotalCop: 1000000,
      costoUnitarioCop: 1000,
      diferenciaCambioCop: 0,
      esProvisional: true,
    },
  ],
};

const orden = {
  id: "o-1",
  codigo: "IMP-0001",
  numeroOrden: "OC-55",
  fechaOrden: "2026-10-01T00:00:00.000Z",
  incoterm: "FOB",
  lugarPactado: null,
  proveedorId: "p-1",
  proveedorExtranjero: "Proveedor Prueba Ltd",
  proveedor: {
    id: "p-1",
    nombre: "Proveedor Prueba Ltd",
    nit: "900",
    requisitos: [
      {
        id: "r-1",
        tipo: "Documento",
        nombre: "Certificado de análisis",
        descripcion: "Por lote",
        obligatorio: true,
      },
    ],
  },
  paisOrigen: "China",
  moneda: "USD",
  formaPago: null,
  condicionPago: null,
  detallePago: null,
  trmPactada: 4000,
  tasaCambioFecha: null,
  tasaCambioFuente: null,
  fechaRequeridaLlegada: null,
  valorEstimadoTotal: 5000,
  estado: "Confirmada",
  fechaEstimadaCierre: null,
  fechaCierre: null,
  observaciones: null,
  responsable: { id: "u-1", nombre: "Ana" },
  createdAt: "2026-10-01T00:00:00.000Z",
  items: [
    {
      id: "i-1",
      itemRowId: null,
      descripcion: "Resina de prueba",
      referencia: null,
      referenciaProveedor: null,
      unidadMedida: "KG",
      subpartidaArancelariaId: null,
      subpartida: null,
      cantidad: 1000,
      pesoKg: 1000,
      volumenM3: null,
      valorUnitarioFob: 5,
    },
  ],
  lotes: [lote],
  historial: [],
  actividades: [],
  novedades: [],
  pagos: [
    {
      id: "pg-1",
      concepto: "Anticipo 30%",
      valor: 1500,
      moneda: "USD",
      estado: "Pendiente",
      fechaVencimiento: null,
      fechaPago: null,
      comprobante: { nombre: "comprobante.pdf" },
    },
  ],
  documentos: [
    {
      id: "d-1",
      tipo: "Proforma Invoice",
      nombreOriginal: "proforma-manual.pdf",
      mime: "application/pdf",
      tamano: 1000,
      subidoPorNombre: "Ana",
      createdAt: "2026-10-02T00:00:00.000Z",
      origen: null,
      origenFecha: null,
      datosExtraidos: null,
    },
  ],
  situacionActual: {
    etapa: "Transito",
    descripcion: "En camino",
    proximaAccion: null,
    responsable: null,
    fechaObjetivo: null,
    bloqueada: false,
  },
};

const render = () => {
  const Pantalla = (Route as unknown as { component: ComponentType }).component;
  return renderToStaticMarkup(<Pantalla />);
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-10T12:00:00Z"));
  m.orden = orden;
  m.conPermisos = true;
});

describe("pantalla de detalle de una importación", () => {
  it("muestra el contenido de cada pestaña", () => {
    const html = render();
    for (const texto of [
      "IMP-0001",
      "Requisitos del Proveedor",
      "Certificado de análisis",
      "Ítems de la Orden",
      "Resina de prueba",
      "proforma-manual.pdf",
      "BL/AWB MAEU100GX21391",
      "Buque Prueba",
      "Retraso estimado: 3 día(s)",
      "bl-prueba.pdf",
      "Expediente aduanero",
      "DIM-123",
      "Historia de la importación",
      "Anticipo 30%",
    ]) {
      expect(html).toContain(texto);
    }
  });

  it("con permisos ofrece las acciones de gestión", () => {
    const html = render();
    for (const texto of [
      "Cerrar importación",
      "Registrar Lote",
      "Sincronizar ahora",
      "Agregar",
      "Eliminar",
    ]) {
      expect(html).toContain(texto);
    }
  });

  it("sin permisos no ofrece ninguna acción de gestión", () => {
    m.conPermisos = false;
    const html = render();
    expect(html).toContain("BL/AWB MAEU100GX21391");
    for (const texto of ["Cerrar importación", "Registrar Lote", "Sincronizar ahora", "Eliminar"]) {
      expect(html).not.toContain(texto);
    }
  });

  it("una orden sin lotes ni pagos muestra los estados vacíos", () => {
    m.orden = { ...orden, lotes: [], pagos: [] };
    const html = render();
    expect(html).toContain("Sin lotes de embarque");
    expect(html).toContain("Sin pagos");
  });
});
