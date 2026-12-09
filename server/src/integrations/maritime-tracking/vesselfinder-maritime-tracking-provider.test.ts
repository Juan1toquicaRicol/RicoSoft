import { describe, expect, it, vi } from "vitest";
import { VesselFinderMaritimeTrackingProvider } from "./vesselfinder-maritime-tracking-provider";

const resp = (cuerpo: unknown, ok = true, status = 200) =>
  ({ ok, status, json: async () => cuerpo }) as unknown as Response;
const prov = (f: ReturnType<typeof vi.fn>) =>
  new VesselFinderMaritimeTrackingProvider("CLAVE-X", f as unknown as typeof fetch);

describe("VesselFinder", () => {
  it("convierte la posición AIS y consulta por IMO", async () => {
    const f = vi.fn().mockResolvedValue(
      resp([
        {
          AIS: {
            MMSI: 123,
            IMO: 9175717,
            NAME: "WAN HAI 372",
            LATITUDE: 4.5,
            LONGITUDE: -77.1,
            SPEED: 14.2,
            COURSE: 200,
            DESTINATION: "BUENAVENTURA",
            ETA: "2026-12-12 10:00:00",
            TIMESTAMP: "2026-12-09 08:30:00 UTC",
          },
        },
      ]),
    );
    const r = await prov(f).buscarBuque({ imo: "9175717" });
    expect(String(f.mock.calls[0][0])).toContain("imo=9175717");
    expect(r).toMatchObject({
      nombre: "WAN HAI 372",
      imo: "9175717",
      latitud: 4.5,
      longitud: -77.1,
      velocidadNudos: 14.2,
      destino: "BUENAVENTURA",
    });
    expect(r?.etaEstimada?.toISOString()).toBe("2026-12-12T10:00:00.000Z");
    expect(r?.ultimaActualizacion.toISOString()).toBe("2026-12-09T08:30:00.000Z");
  });
  it("sin IMO/MMSI no consulta; lista vacía = no encontrado", async () => {
    const f = vi.fn().mockResolvedValue(resp([]));
    expect(await prov(f).buscarBuque({ nombre: "X" })).toBeNull();
    expect(f).not.toHaveBeenCalled();
    expect(await prov(f).buscarBuque({ imo: "9175717" })).toBeNull();
  });
  it("error del proveedor lanza sin exponer la clave", async () => {
    const f = vi.fn().mockResolvedValue(resp({ error: "Invalid Userkey!" }));
    await expect(prov(f).buscarBuque({ imo: "9175717" })).rejects.toThrow(/Invalid Userkey/);
    const g = vi.fn().mockRejectedValue(new Error("https://x?userkey=CLAVE-X"));
    await expect(prov(g).buscarBuque({ imo: "1" })).rejects.not.toThrow(/CLAVE-X/);
  });
});
