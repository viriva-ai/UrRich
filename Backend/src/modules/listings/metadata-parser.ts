import {
  parse,
  parseFragment,
  type DefaultTreeAdapterTypes,
} from "parse5";

type HtmlNode = DefaultTreeAdapterTypes.Node;
type HtmlElement = DefaultTreeAdapterTypes.Element;

export type ParsedWebsiteMetadata = {
  title: string;
  description: string;
  imageUrls: string[];
  faviconUrls: string[];
};

const IGNORED_TEXT_ELEMENTS = new Set([
  "noscript",
  "script",
  "style",
  "template",
]);

export function extractWebsiteMetadata(
  html: string,
  documentUrl: string,
): ParsedWebsiteMetadata {
  const document = parse(html);
  const metadata = new Map<string, string[]>();
  const linkUrls = new Map<string, string[]>();
  let htmlTitle = "";

  visitElements(document, (element) => {
    if (element.tagName === "meta") {
      const content = getAttribute(element, "content");
      if (!content) {
        return;
      }

      for (const key of [
        getAttribute(element, "property"),
        getAttribute(element, "name"),
      ]) {
        const normalizedKey = key?.trim().toLowerCase();
        if (normalizedKey) {
          appendValue(metadata, normalizedKey, content);
        }
      }
      return;
    }

    if (element.tagName === "title" && !htmlTitle) {
      htmlTitle = readText(element);
      return;
    }

    if (element.tagName === "link") {
      const href = getAttribute(element, "href");
      const rel = getAttribute(element, "rel");
      if (!href || !rel) {
        return;
      }

      for (const token of rel.toLowerCase().split(/\s+/).filter(Boolean)) {
        appendValue(linkUrls, token, href);
      }
    }
  });

  const hostname = new URL(documentUrl).hostname.replace(/^www\./, "");
  const title = firstCleanText(
    metadata.get("og:title"),
    metadata.get("twitter:title"),
    [htmlTitle],
    [hostname],
  ).slice(0, 80);
  const description = firstCleanText(
    metadata.get("og:description"),
    metadata.get("twitter:description"),
    metadata.get("description"),
  ).slice(0, 160);
  const appleTouchIcons = [
    ...(linkUrls.get("apple-touch-icon") ?? []),
    ...(linkUrls.get("apple-touch-icon-precomposed") ?? []),
  ];
  const faviconUrls = resolveHttpsUrls(
    [...appleTouchIcons, ...(linkUrls.get("icon") ?? [])],
    documentUrl,
  );
  const imageUrls = resolveHttpsUrls(
    [
      ...(metadata.get("og:image") ?? []),
      ...(metadata.get("twitter:image") ?? []),
      ...appleTouchIcons,
      ...(linkUrls.get("icon") ?? []),
    ],
    documentUrl,
  );

  return { title, description, imageUrls, faviconUrls };
}

function visitElements(
  node: HtmlNode,
  visitor: (element: HtmlElement) => void,
): void {
  if ("tagName" in node) {
    visitor(node);
  }
  if ("childNodes" in node) {
    for (const child of node.childNodes) {
      visitElements(child, visitor);
    }
  }
}

function getAttribute(element: HtmlElement, name: string): string | undefined {
  return element.attrs.find((attribute) => attribute.name === name)?.value;
}

function appendValue(
  values: Map<string, string[]>,
  key: string,
  value: string,
): void {
  const existing = values.get(key);
  if (existing) {
    existing.push(value);
  } else {
    values.set(key, [value]);
  }
}

function firstCleanText(...candidateGroups: Array<string[] | undefined>): string {
  for (const candidates of candidateGroups) {
    for (const candidate of candidates ?? []) {
      const clean = cleanMetadataText(candidate);
      if (clean) {
        return clean;
      }
    }
  }
  return "";
}

function cleanMetadataText(value: string): string {
  return readText(parseFragment(value)).replace(/\s+/g, " ").trim();
}

function readText(node: HtmlNode): string {
  if ("value" in node) {
    return node.value;
  }
  if ("tagName" in node && IGNORED_TEXT_ELEMENTS.has(node.tagName)) {
    return "";
  }
  if (!("childNodes" in node)) {
    return "";
  }
  return node.childNodes.map(readText).join(" ");
}

function resolveHttpsUrls(candidates: string[], baseUrl: string): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    try {
      const url = new URL(candidate.trim(), baseUrl);
      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        !url.hostname
      ) {
        continue;
      }
      url.hash = "";
      const normalizedUrl = url.toString();
      if (!seen.has(normalizedUrl)) {
        seen.add(normalizedUrl);
        urls.push(normalizedUrl);
      }
    } catch {
      continue;
    }
  }
  return urls;
}