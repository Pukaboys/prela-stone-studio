import { cleanCustomer, type Customer } from "@/lib/office";
import { officeRoutes } from "@/lib/office-api";

export const { GET, POST, DELETE } = officeRoutes<Customer>("customers", cleanCustomer);
