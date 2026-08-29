import type { Checkout } from "./checkout-contracts";

const CHECKOUT_SCRIPT_URL = "https://checkout.razorpay.com/v1/checkout.js";

export async function loadRazorpayCheckout(): Promise<void> {
  if (window.Razorpay) {
    return;
  }

  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${CHECKOUT_SCRIPT_URL}"]`,
    );
    const script = existing ?? document.createElement("script");
    script.addEventListener("load", () => resolve(), { once: true });
    script.addEventListener(
      "error",
      () => reject(new Error("Razorpay Checkout could not load.")),
      { once: true },
    );
    if (!existing) {
      script.src = CHECKOUT_SCRIPT_URL;
      script.async = true;
      document.head.append(script);
    }
  });

  if (!window.Razorpay) {
    throw new Error("Razorpay Checkout is unavailable.");
  }
}

export function openRazorpayCheckout(
  checkout: Checkout,
  appName: string,
  callbacks: {
    onSubmitted: () => void;
    onDismissed: () => void;
    onFailed: () => void;
  },
): void {
  if (!window.Razorpay) {
    throw new Error("Razorpay Checkout is unavailable.");
  }

  const instance = new window.Razorpay({
    key: checkout.publicKeyId,
    amount: checkout.amountPaise,
    currency: checkout.currency,
    order_id: checkout.orderId,
    name: appName,
    description: `Paid placement for ${checkout.listing.title}`,
    handler: callbacks.onSubmitted,
    modal: { ondismiss: callbacks.onDismissed },
  });
  instance.on("payment.failed", callbacks.onFailed);
  instance.open();
}

declare global {
  interface Window {
    Razorpay?: new (options: {
      key: string;
      amount: number;
      currency: string;
      order_id: string;
      name: string;
      description: string;
      handler: () => void;
      modal: { ondismiss: () => void };
    }) => {
      open: () => void;
      on: (event: "payment.failed", callback: () => void) => void;
    };
  }
}