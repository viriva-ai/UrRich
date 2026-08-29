import { isIP } from "node:net";
import { domainToASCII } from "node:url";

export type ListingKind = "url" | "x";

export type NormalizedListingIdentity = {
  kind: ListingKind;
  listingKey: string;
  canonicalUrl: string;
  displayTarget: string;
};

export type ListingIdentityErrorCode =
  | "INVALID_LISTING"
  | "BLOCKED_DESTINATION";

export class ListingIdentityError extends Error {
  constructor(
    public readonly code: ListingIdentityErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ListingIdentityError";
  }
}

const X_HANDLE_PATTERN = /^@[a-zA-Z0-9_]{1,15}$/;

const BLOCKED_NETWORK_HOSTS = [
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata.aws.internal",
] as const;

const BLOCKED_NETWORK_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".home",
  ".lan",
] as const;

const BLOCKED_MESSAGING_HOSTS = [
  "t.me",
  "telegram.me",
  "telegram.org",
  "wa.me",
  "whatsapp.com",
  "discord.gg",
  "discord.com",
  "signal.group",
] as const;

const BLOCKED_SHORTENER_HOSTS = [
  "bit.ly",
  "buff.ly",
  "goo.gl",
  "is.gd",
  "ow.ly",
  "rebrand.ly",
  "shorturl.at",
  "t.co",
  "tinyurl.com",
] as const;

function matchesHost(hostname: string, candidate: string): boolean {
  return hostname === candidate || hostname.endsWith(`.${candidate}`);
}

function isBlockedHostname(
  hostname: string,
  additionalBlockedHosts: readonly string[],
): boolean {
  if (
    BLOCKED_NETWORK_HOSTS.some((host) => matchesHost(hostname, host)) ||
    BLOCKED_NETWORK_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
  ) {
    return true;
  }

  const deniedHosts = [
    ...BLOCKED_MESSAGING_HOSTS,
    ...BLOCKED_SHORTENER_HOSTS,
    ...additionalBlockedHosts,
  ];

  return deniedHosts.some((host) => matchesHost(hostname, host));
}

function normalizeXHandle(input: string): NormalizedListingIdentity {
  if (!X_HANDLE_PATTERN.test(input)) {
    throw new ListingIdentityError(
      "INVALID_LISTING",
      "Enter an X handle in @username form using up to 15 letters, numbers, or underscores.",
    );
  }

  const handle = input.toLowerCase();
  return {
    kind: "x",
    listingKey: `x:${handle}`,
    canonicalUrl: `https://x.com/${handle.slice(1)}`,
    displayTarget: handle,
  };
}

export function normalizeListingIdentity(
  rawInput: string,
  additionalBlockedHosts: readonly string[] = [],
): NormalizedListingIdentity {
  const input = rawInput.trim();

  if (input.startsWith("@")) {
    return normalizeXHandle(input);
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(input);
  } catch {
    throw new ListingIdentityError(
      "INVALID_LISTING",
      "Enter a complete HTTPS URL or an X handle in @username form.",
    );
  }

  if (parsedUrl.protocol !== "https:") {
    throw new ListingIdentityError(
      "INVALID_LISTING",
      "Only HTTPS destinations are accepted.",
    );
  }

  if (parsedUrl.username || parsedUrl.password) {
    throw new ListingIdentityError(
      "INVALID_LISTING",
      "URLs containing credentials are not accepted.",
    );
  }

  const hostname = domainToASCII(parsedUrl.hostname.toLowerCase());
  const unwrappedHostname = hostname.replace(/^\[|\]$/g, "");

  if (!hostname || isIP(unwrappedHostname) !== 0) {
    throw new ListingIdentityError(
      "BLOCKED_DESTINATION",
      "IP-address destinations are not accepted.",
    );
  }

  const normalizedAdditionalHosts = additionalBlockedHosts
    .map((host) => domainToASCII(host.trim().toLowerCase()))
    .filter(Boolean);

  if (isBlockedHostname(hostname, normalizedAdditionalHosts)) {
    throw new ListingIdentityError(
      "BLOCKED_DESTINATION",
      "This destination is not allowed.",
    );
  }

  const pathname =
    parsedUrl.pathname === "/"
      ? "/"
      : parsedUrl.pathname.replace(/\/+$/, "");
  const authority = parsedUrl.port
    ? `${hostname}:${parsedUrl.port}`
    : hostname;
  const canonicalUrl = `https://${authority}${pathname}`;

  return {
    kind: "url",
    listingKey: `url:${authority}${pathname}`,
    canonicalUrl,
    displayTarget: authority,
  };
}