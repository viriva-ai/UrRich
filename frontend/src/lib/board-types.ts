export type BoardItem = {
  id: string;
  slug: string;
  kind: "url" | "x";
  displayTarget: string;
  title: string;
  tagline: string | null;
  imageUrl?: string | null;
  faviconUrl?: string | null;
  category: string;
  lifetimeTotalPaise: number;
  clickCount: number;
  rank: number;
};

export type TodayBoardItem = BoardItem & {
  todayTotalPaise: number;
};

export type CategorySummary = {
  name: string;
  slug: string;
  liveListingCount: number;
};

export type ActivityItem = {
  id: string;
  title: string;
  displayTarget: string;
  amountPaise: number;
  timeLabel: string;
};

export type BoardView = {
  appName: string;
  isMock: boolean;
  items: BoardItem[];
  todayItems: TodayBoardItem[];
  categories: CategorySummary[];
  activity: ActivityItem[];
};

export type RankedBoardView = {
  appName: string;
  isMock: boolean;
  items: BoardItem[];
};

export type TodayBoardView = {
  appName: string;
  isMock: boolean;
  items: TodayBoardItem[];
};

export type CategoriesView = {
  appName: string;
  isMock: boolean;
  items: CategorySummary[];
};

export type CategoryBoardView = RankedBoardView & {
  category: { name: string; slug: string };
};

export type ProductListing = BoardItem & {
  canonicalUrl: string;
};

export type ProductView = {
  appName: string;
  isMock: boolean;
  listing: ProductListing;
};