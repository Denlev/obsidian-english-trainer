import { requestUrl } from "obsidian";

declare const __DEV__: boolean;

/**
 * One-time purchase through Lemon Squeezy license keys.
 * Fill in the store and product ids and the checkout link after creating the product.
 * Until then, purchasing is shown as unavailable (dev builds accept the key DEV-UNLOCK).
 */
export const LICENSE_CONFIG = {
  storeId: 0,
  productIds: [] as number[],
  buyUrl: "",
};

/** How often a stored key is re-checked. Network errors never lock the user out. */
export const REVALIDATE_MS = 7 * 24 * 60 * 60 * 1000;

const API = "https://api.lemonsqueezy.com/v1/licenses";
const DEV_KEY = "DEV-UNLOCK";

export interface ActivationResult {
  ok: boolean;
  instanceId?: string;
  message: string;
}

interface LsResponse {
  activated?: boolean;
  valid?: boolean;
  error?: string | null;
  instance?: { id: string } | null;
  meta?: { store_id: number; product_id: number } | null;
}

export function purchaseConfigured(): boolean {
  return LICENSE_CONFIG.storeId > 0 && LICENSE_CONFIG.buyUrl.length > 0;
}

async function post(path: string, form: Record<string, string>): Promise<LsResponse | null> {
  try {
    const res = await requestUrl({
      url: `${API}/${path}`,
      method: "POST",
      contentType: "application/x-www-form-urlencoded",
      headers: { Accept: "application/json" },
      body: new URLSearchParams(form).toString(),
      throw: false,
    });
    return res.json as LsResponse;
  } catch {
    return null;
  }
}

function ourProduct(meta: LsResponse["meta"]): boolean {
  if (!meta) return false;
  const productOk = LICENSE_CONFIG.productIds.length === 0 || LICENSE_CONFIG.productIds.includes(meta.product_id);
  return meta.store_id === LICENSE_CONFIG.storeId && productOk;
}

export async function activateLicense(key: string, instanceName: string): Promise<ActivationResult> {
  const trimmed = key.trim();
  if (__DEV__ && trimmed === DEV_KEY) return { ok: true, instanceId: "dev", message: "Тестовый ключ принят." };
  if (!trimmed) return { ok: false, message: "Введите ключ." };
  if (!purchaseConfigured()) return { ok: false, message: "Покупка пока не настроена." };
  const res = await post("activate", { license_key: trimmed, instance_name: instanceName });
  if (!res) return { ok: false, message: "Нет связи с сервером лицензий. Попробуйте позже." };
  if (!res.activated || !res.instance) return { ok: false, message: res.error || "Ключ не подошёл." };
  if (!ourProduct(res.meta)) return { ok: false, message: "Этот ключ от другого продукта." };
  return { ok: true, instanceId: res.instance.id, message: "Полная версия открыта. Спасибо!" };
}

/** true / false from the server, or null when the server could not be reached. */
export async function validateLicense(key: string, instanceId: string): Promise<boolean | null> {
  if (__DEV__ && key === DEV_KEY) return true;
  const res = await post("validate", { license_key: key, instance_id: instanceId });
  if (!res || res.valid === undefined) return null;
  return res.valid && ourProduct(res.meta);
}

export async function deactivateLicense(key: string, instanceId: string): Promise<void> {
  if (__DEV__ && key === DEV_KEY) return;
  await post("deactivate", { license_key: key, instance_id: instanceId });
}
