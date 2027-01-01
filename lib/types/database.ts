// Hand-written types matching supabase/migrations/0001_init.sql
// Replace with `supabase gen types typescript` output once project is connected.

export type UserRole = "admin" | "staff";
export type ChannelType = "phone" | "line" | "line_oa" | "fb" | "fb_page" | "other";
export type JobStatus =
  | "received"
  | "designing"
  | "awaiting_approval"
  | "sent_to_factory"
  | "producing"
  | "qc"
  | "ready_to_ship"
  | "shipped"
  | "completed"
  | "cancelled";
export type PriorityLevel = "normal" | "urgent" | "rush";
export type FactoryJobStatus = "sent" | "producing" | "sewing" | "qc" | "returned";
export type FileKind = "artwork" | "mockup" | "slip" | "reference" | "other";
export type PaymentType = "deposit" | "full" | "refund";
export type ShipmentStatus = "preparing" | "shipped" | "in_transit" | "delivered" | "returned";
export type MockupStatus = "draft" | "awaiting_approval" | "approved" | "rejected";

export interface User {
  id: string;
  email: string;
  name: string | null;
  avatar_url: string | null;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  calendar_token: string;
  line_user_id_personal: string | null;
}

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  primary_channel: ChannelType;
  note: string | null;
  team_name: string | null;
  default_job_label: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface JobLineItem {
  id: string;
  job_id: string;
  product_type: string | null;
  collar_type: string | null;
  description: string | null;
  quantity: number;
  unit_sale_price: number;
  unit_cost: number;
  factory_id: string | null;
  position: number;
  created_at: string;
}

export interface CustomerChannel {
  id: string;
  customer_id: string;
  channel_type: ChannelType;
  external_id: string | null;
  display_name: string | null;
  note: string | null;
  created_at: string;
}

export type FactoryMessageAuthor = "admin" | "factory";
export type FactoryMessageKind = "text" | "progress" | "issue" | "complete" | "question";
export type FactoryProductionStage = "layout" | "print" | "sew" | "ship";

export interface FactoryMessage {
  id: string;
  factory_job_id: string;
  job_id: string;
  author: FactoryMessageAuthor;
  author_name: string | null;
  kind: FactoryMessageKind;
  message: string | null;
  stage: FactoryProductionStage | null;
  progress_value: number | null;
  read_by_admin: boolean;
  read_by_factory: boolean;
  created_at: string;
}

export interface CatalogCategory {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  icon: string | null;
  position: number;
  is_active: boolean;
  created_at: string;
}

export interface CatalogItem {
  id: string;
  category_id: string;
  name: string;
  description: string | null;
  thumbnail_path: string | null;
  image_paths: string[];
  attributes: Record<string, unknown>;
  is_active: boolean;
  position: number;
  created_at: string;
  updated_at: string;
}

export interface DigestRecipient {
  id: string;
  name: string | null;
  line_user_id: string;
  is_active: boolean;
  created_at: string;
}

export type ExpenseCategory =
  | "factory"
  | "material"
  | "shipping"
  | "rent"
  | "salary"
  | "marketing"
  | "utility"
  | "equipment"
  | "other";

export interface Expense {
  id: string;
  category: ExpenseCategory;
  amount: number;
  paid_at: string;
  note: string | null;
  job_id: string | null;
  created_by: string | null;
  created_at: string;
}

export type InquiryStatus = "new" | "contacted" | "quoted" | "converted" | "rejected";

export interface Inquiry {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  line_id: string | null;
  team_name: string | null;
  product_type: string | null;
  quantity: number | null;
  budget: number | null;
  message: string | null;
  status: InquiryStatus;
  converted_to_customer_id: string | null;
  admin_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface Design {
  id: string;
  code: string;
  name: string;
  description: string | null;
  sport_type: string | null;
  colors: string[];
  tags: string[];
  thumbnail_path: string | null;
  image_paths: string[];
  suggested_price: number | null;
  suggested_cost: number | null;
  is_favorite: boolean;
  is_public: boolean;
  use_count: number;
  note: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Factory {
  id: string;
  name: string;
  strengths: string | null;
  lead_time_days: number | null;
  quality_score: number | null;
  base_price: number | null;
  notes: string | null;
  is_active: boolean;
  created_at: string;
}

export interface Job {
  id: string;
  job_code: string;
  customer_id: string;
  factory_id: string | null;
  product_type: string | null;
  quantity: number;
  sale_price: number;
  discount: number;
  cost: number;
  shipping_cost: number;
  other_cost: number;
  status: JobStatus;
  priority: PriorityLevel;
  received_at: string;
  due_date: string | null;
  track_token: string;
  note: string | null;
  created_by: string | null;
  assignee: string | null;
  created_at: string;
  updated_at: string;
  layout_progress: number;
  print_progress: number;
  sew_progress: number;
  ship_progress: number;
  job_label: string | null;
  delivery_address: string | null;
  delivery_method: string | null;
  production_options: string[];
  factory_cost_paid_at: string | null;
  customer_shipping_fee: number;
  sample_status: string;
  sample_approved_at: string | null;
  sample_note: string | null;
  order_confirm_token: string;
  order_confirmed_at: string | null;
  order_confirmed_by: string | null;
  roster_token: string;
  roster_submitted_at: string | null;
  sheet_url: string | null;
}

export interface Claim {
  id: string;
  job_id: string;
  reason: string;
  fault: string;
  status: string;
  resolution: string | null;
  created_at: string;
  resolved_at: string | null;
  created_by: string | null;
}

export interface ProductionOptionPreset {
  id: string;
  label: string;
  created_at: string;
}

export interface JobItem {
  id: string;
  job_id: string;
  name: string | null;
  number: string | null;
  size: string | null;
  sponsor: string | null;
  note: string | null;
  item_type: string | null;
  quantity: number;
  produced: boolean;
  produced_at: string | null;
  position: number;
  created_at: string;
}

export interface JobFile {
  id: string;
  job_id: string;
  kind: FileKind;
  storage_path: string;
  file_name: string;
  file_size: number | null;
  mime_type: string | null;
  version: number;
  uploaded_by: string | null;
  created_at: string;
}

export interface JobTimeline {
  id: string;
  job_id: string;
  event_type: string;
  description: string | null;
  metadata: Record<string, unknown> | null;
  actor_id: string | null;
  created_at: string;
}

export interface FactoryJob {
  id: string;
  job_id: string;
  factory_id: string;
  status: FactoryJobStatus;
  sent_at: string | null;
  returned_at: string | null;
  cost: number | null;
  note: string | null;
  portal_token: string | null;
  created_at: string;
  updated_at: string;
}

export interface Payment {
  id: string;
  job_id: string;
  type: PaymentType;
  amount: number;
  slip_path: string | null;
  paid_at: string;
  note: string | null;
  recorded_by: string | null;
  created_at: string;
}

export interface Shipment {
  id: string;
  job_id: string;
  carrier: string | null;
  tracking_no: string | null;
  status: ShipmentStatus;
  shipped_at: string | null;
  delivered_at: string | null;
  note: string | null;
  created_at: string;
}

export interface Notification {
  id: string;
  job_id: string | null;
  customer_id: string | null;
  channel: ChannelType | null;
  template: string;
  payload: Record<string, unknown> | null;
  status: string;
  sent_at: string | null;
  created_at: string;
}

export interface LineWebhookEvent {
  id: string;
  event_type: string;
  line_user_id: string | null;
  message_text: string | null;
  raw_payload: Record<string, unknown>;
  customer_id: string | null;
  linked_at: string | null;
  created_at: string;
}

export interface FactoryCheckin {
  id: string;
  job_id: string;
  factory_id: string | null;
  status: string;
  note: string | null;
  checked_in_by: string | null;
  created_at: string;
}

export interface ShopInfo {
  id: number;
  shop_name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  tax_id: string | null;
  bank_info: string | null;
  logo_url: string | null;
  bank_balance: number | null;
  bank_balance_updated_at: string | null;
  charge_customer_shipping: boolean;
  free_ship_min_qty: number;
  customer_ship_fee: number;
  line_url: string | null;
  default_deposit_pct: number;
  updated_at: string;
}

export type QuotationStatus = "draft" | "sent" | "accepted" | "converted" | "expired" | "cancelled";

export interface PricingProduct {
  id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
}

export interface PricingTier {
  id: string;
  product_id: string;
  min_qty: number;
  max_qty: number | null;
  unit_price: number;
  sort_order: number;
}

export interface PricingSizeSurcharge {
  id: string;
  size: string;
  surcharge: number;
  sort_order: number;
}

export interface PricingAddon {
  id: string;
  name: string;
  price: number;
  is_active: boolean;
  sort_order: number;
}

export interface QuotationItem {
  label: string;
  qty: number;
  unit: number;
  amount: number;
}

export interface Quotation {
  id: string;
  quote_code: string;
  customer_name: string;
  customer_phone: string | null;
  customer_id: string | null;
  product_name: string;
  quantity: number;
  unit_price: number;
  items: QuotationItem[];
  subtotal: number;
  discount: number;
  total: number;
  deposit_pct: number;
  deposit_amount: number;
  note: string | null;
  valid_until: string | null;
  status: QuotationStatus;
  converted_job_id: string | null;
  created_by: string | null;
  created_at: string;
}

export interface ChatBotSettings {
  id: number;
  mode: "off" | "test" | "on";
  owner_line_ids: string[];
  enabled_at: string | null;
  updated_at: string;
  /** มีหลังรัน migration 0045 */
  approvals_mode?: "off" | "test" | "on";
}

export interface JobApproval {
  id: string;
  ref: number;
  job_id: string;
  gate: "factory" | "shipping" | "accounting";
  is_test: boolean;
  status: "pending" | "approved" | "sent_back" | "closed";
  shown_key: string | null;
  shown_complete: boolean;
  core_key: string | null;
  reason: string | null;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChatImage {
  id: string;
  source_id: string;
  role: "owner" | "customer";
  conversation_id: string | null;
  url: string;
  preview_url: string;
  used_at: string | null;
  created_at: string;
}

export interface OwnerTask {
  id: string;
  ref: number;
  kind: "expense" | "post";
  payload: Record<string, unknown>;
  is_test: boolean;
  status: "pending" | "approved" | "cancelled";
  source_id: string | null;
  created_at: string;
  decided_at: string | null;
}

export interface ChatConversation {
  id: string;
  ref: number;
  channel: "line" | "messenger";
  external_id: string;
  display_name: string | null;
  mode: "bot" | "human";
  stage: "selling" | "designing" | "design_review" | "awaiting_deposit" | "slip_sent" | "deposit_paid";
  order_data: unknown;
  quoted_key: string | null;
  quotation_id: string | null;
  last_alert_at: string | null;
  owner_cleared: boolean;
  /** มีหลังรัน migration 0047 */
  pending?: { kind: "ask" | "ai" | "hold" | "rush" | "price"; q: string }[];
  design_since?: string | null;
  design_chased_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChatMessageRow {
  id: string;
  seq: number;
  conversation_id: string;
  role: "customer" | "bot" | "owner";
  kind: string;
  body: string;
  external_id: string | null;
  created_at: string;
}

export interface Mockup {
  id: string;
  job_id: string;
  version: number;
  title: string | null;
  description: string | null;
  status: MockupStatus;
  approval_token: string;
  storage_paths: string[];
  decision_note: string | null;
  decided_at: string | null;
  decided_by_name: string | null;
  checklist: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

type Relationship = {
  foreignKeyName: string;
  columns: string[];
  isOneToOne?: boolean;
  referencedRelation: string;
  referencedColumns: string[];
};

type TableDef<Row, Rels extends Relationship[] = []> = {
  Row: Row & Record<string, unknown>;
  Insert: Record<string, unknown>;
  Update: Record<string, unknown>;
  Relationships: Rels;
};

type JobsRelationships = [
  { foreignKeyName: "jobs_customer_id_fkey"; columns: ["customer_id"]; isOneToOne: false; referencedRelation: "customers"; referencedColumns: ["id"] },
  { foreignKeyName: "jobs_factory_id_fkey"; columns: ["factory_id"]; isOneToOne: false; referencedRelation: "factories"; referencedColumns: ["id"] },
  { foreignKeyName: "jobs_created_by_fkey"; columns: ["created_by"]; isOneToOne: false; referencedRelation: "users"; referencedColumns: ["id"] },
  { foreignKeyName: "jobs_assignee_fkey"; columns: ["assignee"]; isOneToOne: false; referencedRelation: "users"; referencedColumns: ["id"] }
];

type CustomerChannelsRelationships = [
  { foreignKeyName: "customer_channels_customer_id_fkey"; columns: ["customer_id"]; isOneToOne: false; referencedRelation: "customers"; referencedColumns: ["id"] }
];

type JobItemsRelationships = [
  { foreignKeyName: "job_items_job_id_fkey"; columns: ["job_id"]; isOneToOne: false; referencedRelation: "jobs"; referencedColumns: ["id"] }
];

type JobFilesRelationships = [
  { foreignKeyName: "job_files_job_id_fkey"; columns: ["job_id"]; isOneToOne: false; referencedRelation: "jobs"; referencedColumns: ["id"] }
];

type JobTimelineRelationships = [
  { foreignKeyName: "job_timeline_job_id_fkey"; columns: ["job_id"]; isOneToOne: false; referencedRelation: "jobs"; referencedColumns: ["id"] }
];

type FactoryJobsRelationships = [
  { foreignKeyName: "factory_jobs_job_id_fkey"; columns: ["job_id"]; isOneToOne: false; referencedRelation: "jobs"; referencedColumns: ["id"] },
  { foreignKeyName: "factory_jobs_factory_id_fkey"; columns: ["factory_id"]; isOneToOne: false; referencedRelation: "factories"; referencedColumns: ["id"] }
];

type PaymentsRelationships = [
  { foreignKeyName: "payments_job_id_fkey"; columns: ["job_id"]; isOneToOne: false; referencedRelation: "jobs"; referencedColumns: ["id"] }
];

type ShipmentsRelationships = [
  { foreignKeyName: "shipments_job_id_fkey"; columns: ["job_id"]; isOneToOne: false; referencedRelation: "jobs"; referencedColumns: ["id"] }
];

type MockupsRelationships = [
  { foreignKeyName: "mockups_job_id_fkey"; columns: ["job_id"]; isOneToOne: false; referencedRelation: "jobs"; referencedColumns: ["id"] }
];

type PricingTiersRelationships = [
  { foreignKeyName: "pricing_tiers_product_id_fkey"; columns: ["product_id"]; isOneToOne: false; referencedRelation: "pricing_products"; referencedColumns: ["id"] }
];

type QuotationsRelationships = [
  { foreignKeyName: "quotations_customer_id_fkey"; columns: ["customer_id"]; isOneToOne: false; referencedRelation: "customers"; referencedColumns: ["id"] },
  { foreignKeyName: "quotations_converted_job_id_fkey"; columns: ["converted_job_id"]; isOneToOne: false; referencedRelation: "jobs"; referencedColumns: ["id"] },
  { foreignKeyName: "quotations_created_by_fkey"; columns: ["created_by"]; isOneToOne: false; referencedRelation: "users"; referencedColumns: ["id"] }
];

export type Database = {
  public: {
    Tables: {
      users: TableDef<User>;
      customers: TableDef<Customer>;
      customer_channels: TableDef<CustomerChannel, CustomerChannelsRelationships>;
      factories: TableDef<Factory>;
      jobs: TableDef<Job, JobsRelationships>;
      job_items: TableDef<JobItem, JobItemsRelationships>;
      job_files: TableDef<JobFile, JobFilesRelationships>;
      job_timeline: TableDef<JobTimeline, JobTimelineRelationships>;
      factory_jobs: TableDef<FactoryJob, FactoryJobsRelationships>;
      payments: TableDef<Payment, PaymentsRelationships>;
      shipments: TableDef<Shipment, ShipmentsRelationships>;
      claims: TableDef<Claim>;
      production_option_presets: TableDef<ProductionOptionPreset>;
      notifications: TableDef<Notification>;
      mockups: TableDef<Mockup, MockupsRelationships>;
      line_webhook_events: TableDef<LineWebhookEvent>;
      factory_checkins: TableDef<FactoryCheckin>;
      shop_info: TableDef<ShopInfo>;
      job_line_items: TableDef<JobLineItem>;
      factory_messages: TableDef<FactoryMessage>;
      catalog_categories: TableDef<CatalogCategory>;
      catalog_items: TableDef<CatalogItem>;
      inquiries: TableDef<Inquiry>;
      expenses: TableDef<Expense>;
      digest_recipients: TableDef<DigestRecipient>;
      designs: TableDef<Design>;
      customer_comments: TableDef<{ id: string; job_id: string; author_name: string | null; message: string; created_at: string }>;
      pricing_products: TableDef<PricingProduct>;
      pricing_tiers: TableDef<PricingTier, PricingTiersRelationships>;
      pricing_size_surcharges: TableDef<PricingSizeSurcharge>;
      pricing_addons: TableDef<PricingAddon>;
      quotations: TableDef<Quotation, QuotationsRelationships>;
      chat_bot_settings: TableDef<ChatBotSettings>;
      job_approvals: TableDef<JobApproval>;
      owner_tasks: TableDef<OwnerTask>;
      chat_images: TableDef<ChatImage>;
      chat_conversations: TableDef<ChatConversation>;
      chat_messages: TableDef<ChatMessageRow>;
    };
    Views: { [_ in never]: never };
    Functions: {
      generate_job_code: { Args: Record<string, never>; Returns: string };
      generate_quote_code: { Args: Record<string, never>; Returns: string };
      get_public_tracking: { Args: { p_token: string }; Returns: unknown };
      is_staff: { Args: Record<string, never>; Returns: boolean };
      get_mockup_for_approval: { Args: { p_token: string }; Returns: unknown };
      submit_mockup_decision: {
        Args: { p_token: string; p_decision: string; p_note?: string; p_name?: string; p_checklist?: unknown };
        Returns: unknown;
      };
      post_customer_comment: {
        Args: { p_token: string; p_message: string; p_name?: string };
        Returns: unknown;
      };
      get_factory_portal: { Args: { p_token: string }; Returns: unknown };
      factory_post_message: {
        Args: {
          p_token: string;
          p_kind: string;
          p_message: string;
          p_stage?: string | null;
          p_progress_value?: number | null;
          p_author_name?: string | null;
        };
        Returns: string;
      };
      factory_update_stage: {
        Args: { p_token: string; p_stage: string; p_value: number; p_author_name?: string | null };
        Returns: void;
      };
      factory_toggle_item_produced: {
        Args: { p_token: string; p_item_id: string; p_produced: boolean };
        Returns: void;
      };
      factory_mark_group_produced: {
        Args: { p_token: string; p_item_type: string; p_produced: boolean };
        Returns: number;
      };
      get_public_catalog: { Args: Record<string, never>; Returns: unknown };
      get_public_catalog_category: { Args: { p_slug: string }; Returns: unknown };
      get_public_portfolio: { Args: Record<string, never>; Returns: unknown };
      submit_inquiry: {
        Args: {
          p_name: string;
          p_phone?: string | null;
          p_email?: string | null;
          p_line_id?: string | null;
          p_team_name?: string | null;
          p_product_type?: string | null;
          p_quantity?: number | null;
          p_budget?: number | null;
          p_message?: string | null;
        };
        Returns: string;
      };
    };
    Enums: {
      user_role: UserRole;
      channel_type: ChannelType;
      job_status: JobStatus;
      priority_level: PriorityLevel;
      factory_job_status: FactoryJobStatus;
      file_kind: FileKind;
      payment_type: PaymentType;
      shipment_status: ShipmentStatus;
      mockup_status: MockupStatus;
    };
    CompositeTypes: { [_ in never]: never };
  };
};
