import type { BackendEquipment } from "../../../services/vendorEquipmentService";
import type { FleetStats } from "./components/dashboardTypes";

export function equipmentStatus(status?: string | null) {
  return status === "OPERATIONAL" || status === "MAINTENANCE" ? status : null;
}

export function summarizeFleet(rows: BackendEquipment[] | null): FleetStats {
  const equipment = rows ?? [];
  const ready = (item: BackendEquipment) => item.status === "OPERATIONAL";
  const complete = rows != null && equipment.every(item => equipmentStatus(item.status) !== null);
  const jetskis = equipment.filter(
    (i) => i.compatibilityGroup === "JET_SKI" || i.name.toLowerCase().includes("mô tô"),
  );
  const boats = equipment.filter(
    (i) => i.compatibilityGroup === "SPEEDBOAT" || i.name.toLowerCase().includes("cano"),
  );
  return {
    total: equipment.length,
    operational: complete ? equipment.filter(ready).length : null,
    maintenance: complete ? equipment.filter(item => item.status === "MAINTENANCE").length : null,
    inspection: null,
    jetskiReady: jetskis.filter(ready).length,
    jetskiTotal: jetskis.length,
    boatReady: boats.filter(ready).length,
    boatTotal: boats.length,
  };
}
