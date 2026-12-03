export interface ScrapedPost {
  name?: string;
  handle?: string;
  url?: string;
  date?: Date;
  text: string;
  truncated: boolean;
  photos: string[];
  videos: number;
  card?: { lines: string[]; href?: string };
  stats: string[];
  quote?: ScrapedPost;
}

export function clean(s: string): string;
export function snowflakeDate(id: string): Date;
export function scrape(root: Element): ScrapedPost;
export function toMarkdown(post: ScrapedPost): string;
