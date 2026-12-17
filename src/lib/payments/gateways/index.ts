import type { Gateway } from "../types";
import { easypaisa } from "./easypaisa";
import { jazzcash } from "./jazzcash";
import type { GatewayAdapter } from "./types";

/** Every real gateway. Adding one = a new adapter file + one line here. */
export const ADAPTERS: { [G in Gateway]: GatewayAdapter<import("../types").GatewayCredentials[G]> } = { jazzcash, easypaisa };

export type { CheckoutAction, CheckoutRequest, GatewayAdapter } from "./types";
