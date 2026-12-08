export type UserRole = 'admin' | 'customer';

export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded';

export type FulfillmentStatus =
  | 'unfulfilled'
  | 'sent_to_supplier'
  | 'shipped'
  | 'delivered'
  | 'rto_returned';

export type CustomerStatus = 'active' | 'inactive' | 'blocked';
export type CustomerTier = 'VIP' | 'Member' | 'New';

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: UserRole;
  status?: CustomerStatus;
  tier?: CustomerTier;
  avatarUrl?: string;
  timezone?: string;
  language?: string;
  bio?: string;
  twoFactorEnabled?: boolean;
  loginCount?: number;
  lastLoginAt?: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

export type PublicUser = Omit<UserRecord, 'passwordHash'>;

export type PromotionType = 'coupon' | 'discount' | 'flash_sale' | 'bogo' | 'free_shipping';

export interface PromotionRecord {
  id: string;
  name: string;
  code: string;
  type: PromotionType;
  description: string;
  discountType: 'percentage' | 'fixed' | 'none';
  discountValue: number;
  usedCount: number;
  usageLimit: number | null;
  discountGivenPaise: number;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ReportTypeKey = 'sales' | 'product' | 'customer' | 'promotion' | 'category';

export interface GeneratedReportRecord {
  id: string;
  name: string;
  type: ReportTypeKey;
  dateRangeLabel: string;
  rangeKey: '7d' | '30d' | '90d' | '1y';
  generatedAt: string;
  status: 'Completed' | 'Scheduled';
}

export type ReviewStatus = 'published' | 'pending' | 'rejected' | 'reported';

export interface ReviewRecord {
  id: string;
  productId: string;
  productTitle: string;
  sku: string;
  productImageUrl: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  verifiedPurchase: boolean;
  rating: number;
  comment: string;
  mediaUrls: string[];
  status: ReviewStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewSettingsRecord {
  autoPublishVerified: boolean;
  minAutoPublishRating: number;
  allowMediaUploads: boolean;
}

export type ReturnRequestType = 'return' | 'refund';
export type ReturnStatus = 'requested' | 'approved' | 'in_transit' | 'refunded' | 'rejected';

export interface ReturnRequestRecord {
  id: string;
  requestNumber: string;
  orderId: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  productId: string;
  productTitle: string;
  sku: string;
  productImageUrl: string;
  reason: string;
  requestType: ReturnRequestType;
  amountPaise: number;
  status: ReturnStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReturnPolicyRecord {
  returnWindowDays: number;
  autoApproveDamaged: boolean;
  restockingFeePct: number;
  policySummary: string;
}

export interface CategoryRecord {
  id: string;
  name: string;
  slug: string;
  description?: string;
  imageUrl?: string;
  sortOrder?: number;
  parentId: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';

export type StockMovementType =
  | 'stock_added'
  | 'stock_deducted'
  | 'order'
  | 'return'
  | 'adjustment';

export interface StockMovementRecord {
  id: string;
  variantId: string;
  productId: string;
  productTitle: string;
  sku: string;
  movementType: StockMovementType;
  previousQuantity: number;
  changedQuantity: number;
  updatedQuantity: number;
  referenceNumber?: string;
  notes?: string;
  updatedBy: string;
  createdAt: string;
}

export interface ProductVariantRecord {
  id: string;
  productId: string;
  sku: string;
  supplierSku: string;
  supplierId: string;
  supplierName: string;
  size: string;
  color: string;
  mrpPaise: number;
  sellingPricePaise: number;
  supplierCostPaise: number;
  isAvailable: boolean;
  stockQuantity?: number;
  minStockThreshold?: number;
  lastStockQuantity?: number;
  outOfStockSince?: string | null;
  imageUrl: string;
  lastAvailabilityUpdate: string;
}

export interface ProductRecord {
  id: string;
  title: string;
  slug: string;
  description: string;
  categoryId: string;
  gstRatePct: number;
  isActive: boolean;
  isArchived: boolean;
  images: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ProductWithVariants extends ProductRecord {
  categoryName: string;
  variants: ProductVariantRecord[];
}

export interface ShippingAddress {
  recipientName: string;
  phone: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export interface OrderItemRecord {
  id: string;
  orderId: string;
  productId: string;
  variantId: string;
  productTitle: string;
  variantLabel: string;
  sku: string;
  supplierSku: string;
  supplierId: string;
  supplierName: string;
  imageUrl: string;
  quantity: number;
  mrpPaise: number;
  sellingPricePaise: number;
  supplierCostPaise: number;
  gstRatePct: number;
}

export interface FulfillmentTimelineEvent {
  id: string;
  status: FulfillmentStatus;
  note: string;
  actorName: string;
  createdAt: string;
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerAvatarUrl?: string;
  shippingAddress: ShippingAddress;
  paymentGateway: 'Razorpay';
  paymentStatus: PaymentStatus;
  razorpayOrderId: string;
  razorpayPaymentId?: string;
  fulfillmentStatus: FulfillmentStatus;
  supplierId?: string;
  supplierName?: string;
  supplierOrderId?: string;
  courierName?: string;
  trackingUrl?: string;
  trackingNumber?: string;
  trackingEmailSentAt?: string;
  subtotalPaise: number;
  gstPaise: number;
  shippingPaise: number;
  totalPaise: number;
  timeline: FulfillmentTimelineEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface OrderWithItems extends OrderRecord {
  items: OrderItemRecord[];
}

export interface ProcessedWebhookRecord {
  id: string;
  eventId: string;
  eventType: string;
  razorpayOrderId: string;
  processedAt: string;
}

export type SupplierTier = 'Preferred' | 'Standard' | 'New';

export interface SupplierRecord {
  id: string;
  name: string;
  contactName: string;
  email: string;
  phone: string;
  city: string;
  leadTimeDays: number;
  dispatchMode: 'api' | 'email' | 'manual';
  apiEndpoint?: string;
  tier?: SupplierTier;
  categoryName?: string;
  commissionPct?: number;
  rating?: number;
  brandColor?: string;
  isActive: boolean;
  createdAt: string;
}

export interface SupplierDispatchRecord {
  id: string;
  orderId: string;
  orderNumber: string;
  supplierId: string;
  supplierName: string;
  supplierOrderId: string;
  channel: 'api' | 'email' | 'manual';
  poNumber: string;
  itemCount: number;
  totalSupplierCostPaise: number;
  notes?: string;
  dispatchedBy: string;
  dispatchedAt: string;
}

export interface StoreSettingsRecord {
  storeName: string;
  legalEntityName: string;
  supportEmail: string;
  supportPhone: string;
  gstin: string;
  businessAddress: string;
  currency: 'INR';
  autoForwardPaidOrders: boolean;
  notifyOnUnfulfilledOrders: boolean;
  notifyOnOutOfStock: boolean;
  notifyOnRtoReturn: boolean;
  reviewSettings?: ReviewSettingsRecord;
  returnPolicy?: ReturnPolicyRecord;
  updatedAt: string;
}

export type AbandonedCartStatus =
  | 'active'
  | 'abandoned'
  | 'reminder_sent'
  | 'recovered'
  | 'expired';

export interface AbandonedCartItemRecord {
  id: string;
  cartId: string;
  productId: string;
  variantId?: string;
  productTitle: string;
  variantLabel?: string;
  sku: string;
  imageUrl: string;
  quantity: number;
  unitPricePaise: number;
  subtotalPaise: number;
}

export interface CartReminderRecord {
  id: string;
  cartId: string;
  reminderNumber: number;
  channel: 'email';
  recipientEmail: string;
  deliveryStatus: 'sent' | 'not_configured' | 'failed';
  reminderType: 'manual' | 'automated';
  sentBy: string;
  sentAt: string;
  errorMessage?: string;
}

export interface AbandonedCartRecord {
  id: string;
  sessionId: string;
  customerId: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  customerType: 'registered' | 'guest';
  recoveryToken: string;
  status: AbandonedCartStatus;
  items: AbandonedCartItemRecord[];
  subtotalPaise: number;
  discountPaise: number;
  shippingPaise: number;
  taxPaise: number;
  totalPaise: number;
  recoveredOrderId?: string;
  recoveredOrderNumber?: string;
  recoveredAmountPaise?: number;
  reminders: CartReminderRecord[];
  createdAt: string;
  lastActivityAt: string;
  abandonedAt: string | null;
  recoveredAt: string | null;
  expiredAt: string | null;
}

export type ShippingRateType = 'flat' | 'weight_based';

export interface ShippingZoneRecord {
  id: string;
  name: string;
  zoneType: 'domestic' | 'international';
  regions: string[];
  pincodePrefixes: string[];
  rateType: ShippingRateType;
  flatRatePaise: number;
  perKgRatePaise: number;
  freeShippingThresholdPaise: number | null;
  estimatedDays: string;
  isActive: boolean;
  updatedAt: string;
}

export interface CourierPartnerRecord {
  id: string;
  provider: 'delhivery' | 'bluedart' | 'shiprocket' | 'dtdc' | 'custom';
  displayName: string;
  mode: 'manual' | 'api';
  apiConfigured: boolean;
  defaultService: string;
  trackingUrlTemplate: string;
  isActive: boolean;
  isDefault: boolean;
  updatedAt: string;
}

export interface StoreDatabase {
  users: UserRecord[];
  categories: CategoryRecord[];
  products: ProductRecord[];
  variants: ProductVariantRecord[];
  orders: OrderRecord[];
  orderItems: OrderItemRecord[];
  processedWebhooks: ProcessedWebhookRecord[];
  suppliers: SupplierRecord[];
  supplierDispatches: SupplierDispatchRecord[];
  promotions: PromotionRecord[];
  generatedReports: GeneratedReportRecord[];
  reviews: ReviewRecord[];
  returns: ReturnRequestRecord[];
  stockMovements?: StockMovementRecord[];
  abandonedCarts?: AbandonedCartRecord[];
  shippingZones?: ShippingZoneRecord[];
  courierPartners?: CourierPartnerRecord[];
  settings: StoreSettingsRecord;
}

export interface DashboardOverviewResponse {
  range: string;
  totalOrders: number;
  ordersInPeriod: number;
  ordersDeltaPct: number;
  totalCustomers: number;
  newCustomersInPeriod: number;
  customersDeltaPct: number;
  ordersFulfilled: number;
  fulfilledInPeriod: number;
  fulfilledDeltaPct: number;
  totalRevenuePaise: number;
  revenueInPeriodPaise: number;
  grossProfitPaise: number;
  revenueDeltaPct: number;
  attentionCount: number;
  pendingPaymentCount: number;
  openReturnsCount?: number;
}

export interface RevenueSeriesPoint {
  label: string;
  dateKey: string;
  revenuePaise: number;
  profitPaise: number;
  paidOrdersCount: number;
}

export interface CustomerInsightsResponse {
  totalRegistered: number;
  newCustomers: number;
  returningCustomers: number;
  prospectCustomers: number;
}

export interface AdminNotification {
  id: string;
  type: 'unfulfilled_paid' | 'out_of_stock' | 'low_stock' | 'restocked' | 'rto_returned';
  title: string;
  description: string;
  href: string;
  createdAt: string;
}
