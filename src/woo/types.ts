/** The parts of WooCommerce REST API v3 responses this server reads. */

import type { AddressInput } from '../privacy/mask.js';

export interface WooTerm {
  id: number;
  name: string;
  slug?: string;
}

export interface WooProduct {
  id: number;
  name: string;
  slug: string;
  type: string;
  status: string;
  sku: string;
  price: string;
  regular_price: string;
  sale_price: string;
  on_sale: boolean;
  total_sales: number | string;
  manage_stock: boolean;
  stock_quantity: number | null;
  stock_status: string;
  categories: WooTerm[];
  description?: string;
  short_description?: string;
  attributes?: { name: string; options: string[]; variation?: boolean }[];
  variations?: number[];
  date_created?: string;
  date_modified?: string;
  permalink?: string;
}

export interface WooVariation {
  id: number;
  sku: string;
  price: string;
  regular_price: string;
  sale_price: string;
  on_sale: boolean;
  stock_status: string;
  stock_quantity: number | null;
  manage_stock: boolean | 'parent';
  attributes: { name: string; option: string }[];
}

export interface WooCategory {
  id: number;
  name: string;
  slug: string;
  parent: number;
  count: number;
}

export interface WooLineItem {
  id: number;
  name: string;
  product_id: number;
  variation_id: number;
  quantity: number;
  sku: string;
  subtotal: string;
  total: string;
}

export interface WooOrder {
  id: number;
  number: string;
  status: string;
  currency: string;
  date_created: string;
  date_paid: string | null;
  date_completed: string | null;
  discount_total: string;
  shipping_total: string;
  total_tax: string;
  total: string;
  customer_id: number;
  customer_note: string;
  payment_method_title: string;
  billing: AddressInput;
  shipping: AddressInput;
  line_items: WooLineItem[];
}

export interface WooOrderNote {
  id: number;
  author: string;
  date_created: string;
  note: string;
  customer_note: boolean;
}

export interface WooCustomer {
  id: number;
  date_created: string;
  email: string;
  first_name: string;
  last_name: string;
  role: string;
  is_paying_customer: boolean;
  billing: AddressInput;
}

export interface WooSetting {
  id: string;
  value: unknown;
}

export interface WooTotal {
  slug: string;
  name: string;
  total: number | string;
}
