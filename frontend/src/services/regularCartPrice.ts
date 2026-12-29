import { serviceCatalogService } from "./serviceCatalogService";
import type { CartItem } from "../store/useCartStore";

export async function fetchRegularCartPrice(item: Pick<CartItem, "serviceId" | "optionId" | "slotId">): Promise<number> {
  const service = await serviceCatalogService.getServiceDetail(item.serviceId, { silent: true });
  const option = service.options?.find((candidate) => candidate.id === item.optionId);
  const slot = service.slots?.find((candidate) => candidate.slotId === item.slotId);
  if (item.optionId && !option) throw new Error("Selected service option is unavailable");
  const price = Number(option?.price ?? slot?.price ?? service.price);
  if (!Number.isFinite(price) || price < 0) throw new Error("Regular price is unavailable");
  return price;
}
