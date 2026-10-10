import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';

export interface CyberNewsItem {
  id: string;
  source: 'NVD' | 'CISA';
  title: string;
  summary: string;
  url: string;
  publishedAt: string;
  severity?: string;
}

@Injectable()
export class NewsService {
  private readonly logger = new Logger(NewsService.name);
  private cache: CyberNewsItem[] = [];
  private lastRefreshAt?: string;

  async getLatest(limit = 20): Promise<{ items: CyberNewsItem[]; lastRefreshAt?: string }> {
    if (this.cache.length === 0) {
      await this.refreshNow();
    }

    return {
      items: this.cache.slice(0, Math.max(1, Math.min(100, limit))),
      lastRefreshAt: this.lastRefreshAt,
    };
  }

  @Cron('0 */30 * * * *')
  async refreshOnSchedule() {
    await this.refreshNow();
  }

  async refreshNow() {
    try {
      const [nvd, cisa] = await Promise.all([
        this.fetchNvdFeed(),
        this.fetchCisaKev(),
      ]);

      this.cache = [...nvd, ...cisa]
        .sort((a, b) => {
          const at = new Date(a.publishedAt).getTime() || 0;
          const bt = new Date(b.publishedAt).getTime() || 0;
          return bt - at;
        })
        .slice(0, 200);

      this.lastRefreshAt = new Date().toISOString();
      this.logger.log(`Cyber news cache updated: ${this.cache.length} items`);
    } catch (error) {
      this.logger.warn(`Cyber news refresh failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async fetchNvdFeed(): Promise<CyberNewsItem[]> {
    const url = 'https://nvd.nist.gov/feeds/xml/cve/misc/nvd-rss-analyzed.xml';
    const res = await fetch(url, { headers: { 'User-Agent': 'cibersistema-news-bot' } });
    if (!res.ok) {
      throw new Error(`NVD feed HTTP ${res.status}`);
    }

    const xml = await res.text();
    const items = this.parseRssItems(xml);

    return items.map((item) => {
      const id = item.title.match(/CVE-\d{4}-\d+/)?.[0] || this.stableId(item.link, item.title);
      const sev = item.description.match(/severity\s*[:=]\s*(critical|high|medium|low)/i)?.[1]?.toUpperCase();
      return {
        id,
        source: 'NVD' as const,
        title: item.title,
        summary: this.stripHtml(item.description).slice(0, 450),
        url: item.link,
        publishedAt: item.pubDate || new Date().toISOString(),
        severity: sev,
      };
    });
  }

  private async fetchCisaKev(): Promise<CyberNewsItem[]> {
    const url = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
    const res = await fetch(url, { headers: { 'User-Agent': 'cibersistema-news-bot' } });
    if (!res.ok) {
      throw new Error(`CISA KEV HTTP ${res.status}`);
    }

    const data = (await res.json()) as {
      vulnerabilities?: Array<{
        cveID?: string;
        vendorProject?: string;
        product?: string;
        vulnerabilityName?: string;
        shortDescription?: string;
        dateAdded?: string;
      }>;
    };

    const rows = data.vulnerabilities ?? [];
    return rows.slice(0, 120).map((row) => {
      const id = row.cveID || this.stableId(row.vulnerabilityName || '', row.product || '');
      const titleParts = [row.cveID, row.vulnerabilityName].filter(Boolean);
      return {
        id,
        source: 'CISA' as const,
        title: titleParts.join(' - ') || 'CISA KEV Entry',
        summary:
          row.shortDescription ||
          `${row.vendorProject || 'Unknown vendor'} ${row.product || ''}`.trim(),
        url: row.cveID
          ? `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(row.cveID)}`
          : 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog',
        publishedAt: row.dateAdded || new Date().toISOString(),
      };
    });
  }

  private parseRssItems(xml: string): Array<{ title: string; link: string; description: string; pubDate: string }> {
    const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
    const items: Array<{ title: string; link: string; description: string; pubDate: string }> = [];

    let match: RegExpExecArray | null;
    while ((match = itemRegex.exec(xml)) !== null) {
      const block = match[1];
      items.push({
        title: this.extractTag(block, 'title'),
        link: this.extractTag(block, 'link'),
        description: this.extractTag(block, 'description'),
        pubDate: this.extractTag(block, 'pubDate'),
      });
    }

    return items.filter((i) => i.title && i.link);
  }

  private extractTag(input: string, tag: string): string {
    const rx = new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'i');
    const m = input.match(rx);
    if (!m) return '';
    return this.decodeXmlEntities((m[1] || '').trim());
  }

  private decodeXmlEntities(value: string): string {
    return value
      .replace(/<!\[CDATA\[|\]\]>/g, '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
  }

  private stripHtml(value: string): string {
    return value.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }

  private stableId(a: string, b: string): string {
    return Buffer.from(`${a}:${b}`).toString('base64').slice(0, 20);
  }
}
