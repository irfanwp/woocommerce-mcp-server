/** Made-up WooCommerce REST responses, shaped like the real ones from the demo store. */

const address = (
  first: string,
  last: string,
  city: string,
  country: string,
  email = '',
  phone = '',
) => ({
  first_name: first,
  last_name: last,
  company: '',
  address_1: '100 Example Street',
  address_2: '',
  city,
  state: '',
  postcode: '00000',
  country,
  email,
  phone,
});

export const products = [
  {
    id: 11,
    name: 'Ceramic Mug',
    slug: 'ceramic-mug',
    type: 'simple',
    status: 'publish',
    sku: 'HOM-MUG-01',
    price: '16',
    regular_price: '16',
    sale_price: '',
    on_sale: false,
    total_sales: 42,
    manage_stock: true,
    stock_quantity: 120,
    stock_status: 'instock',
    categories: [{ id: 3, name: 'Home &amp; Kitchen' }],
    description: '<p>A <strong>made-up</strong> mug.</p>',
    short_description: '<p>Holds coffee.</p>',
    attributes: [],
    variations: [],
    date_created: '2026-11-01T10:00:00',
    date_modified: '2026-12-01T10:00:00',
    permalink: 'http://store.test/product/ceramic-mug/',
  },
  {
    id: 12,
    name: 'Organic Cotton Tee',
    slug: 'organic-cotton-tee',
    type: 'variable',
    status: 'publish',
    sku: 'APP-TEE-01',
    price: '28',
    regular_price: '',
    sale_price: '',
    on_sale: false,
    total_sales: '7',
    manage_stock: false,
    stock_quantity: null,
    stock_status: 'instock',
    categories: [{ id: 1, name: 'Apparel' }],
    description: '',
    short_description: '',
    attributes: [{ name: 'Size', options: ['S', 'M', 'L'], variation: true }],
    variations: [21, 22],
  },
];

export const variations = [
  {
    id: 21,
    sku: 'APP-TEE-01-S',
    price: '28',
    regular_price: '28',
    sale_price: '',
    on_sale: false,
    stock_status: 'instock',
    stock_quantity: 12,
    manage_stock: true,
    attributes: [{ name: 'Size', option: 'S' }],
  },
  {
    id: 22,
    sku: 'APP-TEE-01-L',
    price: '28',
    regular_price: '28',
    sale_price: '',
    on_sale: false,
    stock_status: 'outofstock',
    stock_quantity: 0,
    manage_stock: true,
    attributes: [{ name: 'Size', option: 'L' }],
  },
];

export const categories = [
  { id: 1, name: 'Apparel', slug: 'apparel', parent: 0, count: 6 },
  { id: 3, name: 'Home &amp; Kitchen', slug: 'home-kitchen', parent: 0, count: 5 },
];

export const orders = [
  {
    id: 101,
    number: '101',
    status: 'on-hold',
    currency: 'USD',
    date_created: '2026-12-10T09:15:00',
    date_paid: null,
    date_completed: null,
    discount_total: '0.00',
    shipping_total: '5.00',
    total_tax: '0.00',
    total: '49.00',
    customer_id: 7,
    customer_note: 'Please call me on +1-555-0199 before delivery.',
    payment_method_title: 'Direct bank transfer',
    billing: address('Ava', 'Turner', 'Portland', 'US', 'ava.turner@example.com', '+1-555-0110'),
    shipping: address('Ava', 'Turner', 'Portland', 'US'),
    line_items: [
      {
        id: 1,
        name: 'Ceramic Mug',
        product_id: 11,
        variation_id: 0,
        quantity: 2,
        sku: 'HOM-MUG-01',
        subtotal: '32.00',
        total: '32.00',
      },
      {
        id: 2,
        name: 'Organic Cotton Tee - S',
        product_id: 12,
        variation_id: 21,
        quantity: 1,
        sku: 'APP-TEE-01-S',
        subtotal: '12.00',
        total: '12.00',
      },
    ],
  },
];

export const orderNotes = [
  {
    id: 1,
    author: 'system',
    date_created: '2026-12-10T09:16:00',
    note: 'Awaiting bank transfer. Customer email ava.turner@example.com.',
    customer_note: false,
  },
];

export const customers = [
  {
    id: 7,
    date_created: '2026-10-01T08:00:00',
    email: 'ava.turner@example.com',
    first_name: 'Ava',
    last_name: 'Turner',
    role: 'customer',
    is_paying_customer: true,
    billing: address('Ava', 'Turner', 'Portland', 'US', 'ava.turner@example.com', '+1-555-0110'),
  },
];

export const siteIndex = {
  name: 'Sample Supply Co. (demo store)',
  description: 'Demo store',
  url: 'https://store.test',
  timezone_string: '',
  gmt_offset: '5.5',
};

export const generalSettings = [
  { id: 'woocommerce_currency', value: 'USD' },
  { id: 'woocommerce_default_country', value: 'US:CA' },
];

export const productTotals = [
  { slug: 'simple', name: 'Simple product', total: 18 },
  { slug: 'variable', name: 'Variable product', total: 1 },
];
export const customerTotals = [
  { slug: 'paying', name: 'Paying customer', total: 14 },
  { slug: 'non_paying', name: 'Non-paying customer', total: 2 },
];
export const orderTotals = [
  { slug: 'completed', name: 'Completed', total: 20 },
  { slug: 'on-hold', name: 'On hold', total: 3 },
];
