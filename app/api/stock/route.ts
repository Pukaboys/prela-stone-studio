import { cleanStock, type StockItem } from "@/lib/office";
import { officeRoutes } from "@/lib/office-api";

export const { GET, POST, DELETE } = officeRoutes<StockItem>("stock", cleanStock);
