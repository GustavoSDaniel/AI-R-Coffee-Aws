/**
 * Motor de busca reutilizável — extraído da Lambda `search` para ser
 * compartilhado com o assistente de chat (`buscar_produtos`), sem duplicar
 * código (requisito "reaproveitado, sem duplicar código" do Desafio 2).
 *
 * Encapsula: carregamento do índice no S3 (com verificação de ETag), embedding
 * da consulta (com timeout + cache LRU) e a busca híbrida (`runSearch`).
 */
import {
  BedrockRuntimeClient,
} from "@aws-sdk/client-bedrock-runtime";
import {
  GetObjectCommand,
  HeadObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { embedText } from "./bedrock.js";
import { LruCache } from "./lru.js";
import { runSearch } from "./search.js";
import type { SearchIndex, SearchOutcome } from "./types.js";

export interface SearchEngineOptions {
  region: string;
  indexBucket: string;
  indexKey: string;
  modelId: string;
  dimensions: number;
  minRelevanceCosine: number;
  semanticRankThreshold: number;
  rrfK: number;
  embedTimeoutMs: number;
  cacheSize: number;
  etagTtlMs: number;
}

interface IndexCache {
  etag: string;
  index: SearchIndex;
}

export class SearchEngine {
  private s3: S3Client | null = null;
  private bedrock: BedrockRuntimeClient | null = null;
  private cache: IndexCache | null = null;
  private lastEtagCheck = 0;
  private readonly embedCache: LruCache<string, number[]>;

  constructor(private readonly opts: SearchEngineOptions) {
    this.embedCache = new LruCache(opts.cacheSize);
  }

  private s3Client(): S3Client {
    if (!this.s3) this.s3 = new S3Client({ region: this.opts.region });
    return this.s3;
  }

  private bedrockClient(): BedrockRuntimeClient {
    if (!this.bedrock) {
      this.bedrock = new BedrockRuntimeClient({ region: this.opts.region });
    }
    return this.bedrock;
  }

  async loadIndex(): Promise<SearchIndex> {
    const now = Date.now();
    if (this.cache && now - this.lastEtagCheck < this.opts.etagTtlMs) {
      return this.cache.index;
    }

    try {
      const head = await this.s3Client().send(
        new HeadObjectCommand({
          Bucket: this.opts.indexBucket,
          Key: this.opts.indexKey,
        }),
      );
      const etag = head.ETag ?? "";
      if (this.cache && this.cache.etag === etag) {
        this.lastEtagCheck = now;
        return this.cache.index;
      }

      const get = await this.s3Client().send(
        new GetObjectCommand({
          Bucket: this.opts.indexBucket,
          Key: this.opts.indexKey,
        }),
      );
      const body = get.Body;
      if (!body) throw new Error("Índice de busca vazio no S3.");
      const text = await body.transformToString();
      const index = JSON.parse(text) as SearchIndex;
      this.cache = { etag, index };
      this.lastEtagCheck = now;
      return index;
    } catch (err) {
      // Índice em cache é melhor que nada (degradação graciosa).
      if (this.cache) return this.cache.index;
      throw err;
    }
  }

  async embedQuery(text: string): Promise<number[]> {
    const hit = this.embedCache.get(text);
    if (hit) return hit;
    const vector = await embedText(
      this.bedrockClient(),
      this.opts.modelId,
      text,
      this.opts.dimensions,
      true,
    );
    this.embedCache.set(text, vector);
    return vector;
  }

  async search(query: string, limit: number): Promise<SearchOutcome> {
    const index = await this.loadIndex();
    return runSearch(
      query,
      index.products,
      {
        minRelevanceCosine: this.opts.minRelevanceCosine,
        semanticRankThreshold: this.opts.semanticRankThreshold,
        rrfK: this.opts.rrfK,
        limit,
        embedTimeoutMs: this.opts.embedTimeoutMs,
      },
      (t) => this.embedQuery(t),
    );
  }
}
