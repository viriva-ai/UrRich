import "server-only";

import { connection } from "next/server";

import {
  parseBoard,
  parseCategories,
  parseCategoryBoard,
  parseProduct,
  parseTodayBoard,
} from "./api-parsers";
import type {
  BoardView,
  CategoriesView,
  CategoryBoardView,
  ProductView,
  TodayBoardView,
} from "./board-types";
import {
  MOCK_ACTIVITY,
  MOCK_BOARD_ITEMS,
  MOCK_CATEGORIES,
  MOCK_TODAY_ITEMS,
} from "./mock-board";

export async function getAllTimeBoard(): Promise<BoardView> {
  const appName = getAppName();
  if (getDataSource() === "mock") {
    return {
      appName,
      isMock: true,
      items: MOCK_BOARD_ITEMS,
      todayItems: MOCK_TODAY_ITEMS,
      categories: MOCK_CATEGORIES,
      activity: MOCK_ACTIVITY,
    };
  }

  await connection();
  const apiUrl = requireApiUrl();
  const [board, todayItems, categories] = await Promise.all([
    fetchApiJson(new URL("/v1/board", apiUrl)).then(parseBoard),
    fetchApiJson(new URL("/v1/board/today", apiUrl)).then(parseTodayBoard),
    fetchApiJson(new URL("/v1/categories", apiUrl)).then(parseCategories),
  ]);
  return {
    appName,
    isMock: false,
    items: board,
    todayItems,
    categories,
    activity: [],
  };
}

export async function getTodayPageData(): Promise<TodayBoardView> {
  const appName = getAppName();
  if (getDataSource() === "mock") {
    return { appName, isMock: true, items: MOCK_TODAY_ITEMS };
  }

  await connection();
  return {
    appName,
    isMock: false,
    items: parseTodayBoard(
      await fetchApiJson(new URL("/v1/board/today", requireApiUrl())),
    ),
  };
}

export async function getCategoriesPageData(): Promise<CategoriesView> {
  const appName = getAppName();
  if (getDataSource() === "mock") {
    return { appName, isMock: true, items: MOCK_CATEGORIES };
  }

  await connection();
  return {
    appName,
    isMock: false,
    items: parseCategories(
      await fetchApiJson(new URL("/v1/categories", requireApiUrl())),
    ),
  };
}

export async function getCategoryPageData(
  slug: string,
): Promise<CategoryBoardView | undefined> {
  const appName = getAppName();
  if (getDataSource() === "mock") {
    const category = MOCK_CATEGORIES.find((item) => item.slug === slug);
    if (!category) {
      return undefined;
    }
    return {
      appName,
      isMock: true,
      category: { name: category.name, slug: category.slug },
      items: MOCK_BOARD_ITEMS.filter(
        (item) => item.category === category.name,
      ).map((item, index) => ({ ...item, rank: index + 1 })),
    };
  }

  await connection();
  const response = await fetchApiResponse(
    new URL(`/v1/category/${encodeURIComponent(slug)}`, requireApiUrl()),
  );
  if (response.status === 404) {
    return undefined;
  }
  ensureSuccessful(response);
  return {
    appName,
    isMock: false,
    ...parseCategoryBoard(await response.json()),
  };
}

export async function getProductPageData(
  slug: string,
): Promise<ProductView | undefined> {
  const appName = getAppName();
  if (getDataSource() === "mock") {
    const listing = MOCK_BOARD_ITEMS.find((item) => item.slug === slug);
    if (!listing) {
      return undefined;
    }
    return {
      appName,
      isMock: true,
      listing: {
        ...listing,
        canonicalUrl:
          listing.kind === "x"
            ? `https://x.com/${listing.displayTarget.slice(1)}`
            : `https://${listing.displayTarget}/`,
      },
    };
  }

  await connection();
  const response = await fetchApiResponse(
    new URL(`/v1/listings/${encodeURIComponent(slug)}`, requireApiUrl()),
  );
  if (response.status === 404) {
    return undefined;
  }
  ensureSuccessful(response);
  return {
    appName,
    isMock: false,
    listing: parseProduct(await response.json()),
  };
}

export function getFrontendMode(): "mock" | "api" {
  return getDataSource();
}

export function getPublicPageContext() {
  return {
    appName: getAppName(),
    isMock: getDataSource() === "mock",
    domain: process.env.APP_DOMAIN?.trim() || "urrich.lol",
    companyName:
      process.env.COMPANY_LEGAL_NAME?.trim() || "[COMPANY_LEGAL_NAME]",
    supportEmail: process.env.SUPPORT_EMAIL?.trim() || "[SUPPORT_EMAIL]",
  };
}

export function getBackendApiUrl(path: string): URL {
  return new URL(path, requireApiUrl());
}

async function fetchApiJson(url: URL): Promise<unknown> {
  const response = await fetchApiResponse(url);
  ensureSuccessful(response);
  return response.json();
}

async function fetchApiResponse(url: URL): Promise<Response> {
  return fetch(url, {
    cache: "no-store",
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(5_000),
  });
}

function ensureSuccessful(response: Response): void {
  if (!response.ok) {
    throw new Error(`Fastify API returned HTTP ${response.status}.`);
  }
}

function getAppName(): string {
  return process.env.APP_NAME?.trim() || "Urrich";
}

function getDataSource(): "mock" | "api" {
  const dataSource =
    process.env.DATA_SOURCE ??
    (process.env.NODE_ENV === "production" ? undefined : "mock");
  if (dataSource !== "mock" && dataSource !== "api") {
    throw new Error(
      "DATA_SOURCE must be explicitly set to 'mock' or 'api' in production.",
    );
  }
  return dataSource;
}

function requireApiUrl(): URL {
  const rawApiUrl =
    process.env.API_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://localhost:4000");
  if (!rawApiUrl) {
    throw new Error("API_URL is required when DATA_SOURCE=api.");
  }

  const apiUrl = new URL(rawApiUrl);
  if (apiUrl.protocol !== "http:" && apiUrl.protocol !== "https:") {
    throw new Error("API_URL must use HTTP or HTTPS.");
  }
  if (apiUrl.username || apiUrl.password) {
    throw new Error("API_URL must not contain credentials.");
  }
  const isLoopbackSimulation =
    process.env.LOCAL_E2E_SIMULATION === "1" &&
    ["127.0.0.1", "::1", "localhost"].includes(apiUrl.hostname);
  if (
    process.env.NODE_ENV === "production" &&
    apiUrl.protocol !== "https:" &&
    !isLoopbackSimulation
  ) {
    throw new Error("API_URL must use HTTPS in production.");
  }
  return apiUrl;
}