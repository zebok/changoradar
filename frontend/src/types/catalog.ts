export type StoreKey = 'carrefour' | 'coto' | 'dia' | 'disco' | 'jumbo' | 'vea'

export interface StoreFreshnessInfo {
  store: string
  last_dt: string
  last_scraped_at?: string | null
  age_days: number
  products_count: number
  status: 'fresh' | 'carried_forward' | 'missing'
}

export interface StoreOffer {
  p: number
  lp?: number
  d?: number
  pl?: string
  up?: number
  url?: string
}

export interface CatalogItem {
  id: string
  name: string
  brand: string
  cat: string
  u: string
  up: number
  min: number
  max: number
  sp: number
  disc: number
  best: string
  n: number
  s: Record<string, StoreOffer>
  hp?: boolean
  ean?: string
  img?: string
}

export interface SearchIndexItem {
  id: string
  name: string
  brand: string
  cat: string
  u: string
  up: number | null
  min: number
  max: number
  sp: number
  disc: number
  best: string
  n: number
  s: Record<string, number>
  hp?: boolean
  ean?: string
}

export interface CategorySummary {
  slug: string
  label: string
  count: number
  cross_store_count: number
  deals_count: number
  file: string
  size_kb?: number
}

export interface CatalogIndex {
  schema_version: number
  meta: {
    generated_at_utc: string
    latest_dt: string
    total_items: number
    cross_store_items: number
    stores_freshness: Record<string, StoreFreshnessInfo>
  }
  categories: CategorySummary[]
  featured: CatalogItem[]
}

export interface CategoryPartition {
  slug: string
  label: string
  latest_dt: string
  count: number
  items: CatalogItem[]
}

export interface SearchIndexPayload {
  schema_version: number
  latest_dt: string
  total_items: number
  items: SearchIndexItem[]
}

export interface CompetitivenessRow {
  store: string
  catalog_products: number
  median_price_ars: number
  comparable_eans: number
  times_cheapest: number
  win_rate_pct: number
  price_index_vs_median: number
  deals_15pct_plus: number
}

export interface BasketHistoryRow {
  dt: string
  store: string
  basket_cost_ars: number
  items_found: number
  coverage_pct: number
  dod_inflation_pct: number
  cpi_index_base100: number
}

export interface PriceMoverRow {
  store: string
  product_id: string
  name: string
  brand?: string
  start_price: number
  end_price: number
  change_pct: number
  start_date?: string
  end_date?: string
}

export interface CazabobosRow {
  promo_store: string
  product_name: string
  ean_clean: string
  advertised_list_price: number
  promo_price: number
  advertised_discount_pct: number
  rival_store: string
  rival_price: number
  overprice_vs_rival_pct: number
  promo_url?: string | null
  rival_url?: string | null
}

export interface StockupDeal {
  store: string
  name: string
  brand: string
  cat: string
  price: number
  list_price?: number | null
  discount_pct: number
  unit_price_std?: number | null
  unit_measure: string
  product_url?: string | null
}

export interface AnalyticsPayload {
  generated_at_utc: string
  competitiveness: CompetitivenessRow[]
  basket_history: BasketHistoryRow[]
  weekly_trends: {
    start_date: string | null
    end_date: string | null
    basket_weekly_inflation_pct: number
    tracked_products_count: number
    top_increases: PriceMoverRow[]
    top_drops: PriceMoverRow[]
  }
  cazabobos_examples: CazabobosRow[]
  unit_price_leaders: Record<string, unknown>[]
  stockup_deals: StockupDeal[]
  category_breakdown: Array<{
    macro_category: string
    products_count: number
    median_price: number
    deals_count: number
  }>
  product_trends: Record<string, { dir: 'subio' | 'bajo' | 'estable'; pct: number }>
}

export interface QualityStoreRow {
  store_key: string
  store_name: string
  status: string
  requests_total: number
  requests_success: number
  requests_failed: number
  success_rate_pct: number | null
  avg_latency_ms: number | null
  duration_seconds: number
  records_extracted: number
  circuit_open: boolean
  freshness_status: string
  last_dt: string | null
  age_days: number | null
  active_products: number
}

export interface QualityPayload {
  run_timestamp_utc: string
  dt: string
  mode: string
  funnel: {
    candidates_seen: number
    extractor_rejections: Record<string, number>
    bronze_rows: number
    silver_cleaning_drops: Record<string, number>
    silver_rows_today: number
    active_silver_rows: number
    unique_valid_eans: number
    gold_cross_store_eans: number
  }
  quality_kpis: {
    ean_coverage_pct: number
    url_coverage_pct?: number
    image_coverage_pct?: number
    cross_store_match_rate_pct: number
    stores_total: number
    stores_healthy: number
    carried_forward_stores: string[]
  }
  stores: QualityStoreRow[]
  run_history?: Array<Record<string, unknown>>
}

export interface CartEntry {
  id: string | null
  query: string
  qty: number
  cat?: string
  cloudId?: string
  checked?: boolean
  assignedTo?: string | null
  addedBy?: string | null
}

export interface FavoriteEntry {
  id: string
  name: string
  brand: string
  cat: string
}

export interface UserProfile {
  user_id: string
  display_name: string
  avatar_emoji: string
  simple_mode: boolean
  preferred_stores: string[]
  exclusion_presets: string[]
  custom_exclusions: string[]
  monthly_budget_ars: number | null
  active_household_id: string | null
}

export interface HouseholdMemberRow {
  household_id: string
  user_id: string
  role: 'owner' | 'member'
  nickname: string
  joined_at: string
}

export interface HouseholdSummary {
  id: string
  name: string
  emoji: string
  created_by: string
  defaultListId: string | null
  myRole: 'owner' | 'member'
  members: HouseholdMemberRow[]
}
