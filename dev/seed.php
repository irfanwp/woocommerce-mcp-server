<?php
/**
 * Seeds the local WordPress Playground store with made-up data for development and tests.
 *
 * Everything here is fictional: products, customers (example.com addresses) and orders.
 * scripts/store.mjs replaces the __DEV_CK__ / __DEV_CS__ placeholders with a freshly
 * generated read-only REST API key before the blueprint runs.
 */

require_once '/wordpress/wp-load.php';

// No emails from a throwaway store.
add_filter( 'pre_wp_mail', '__return_false' );

mt_srand( 20261219 );

update_option( 'blogname', 'Sample Supply Co. (demo store)' );
update_option( 'permalink_structure', '/%postname%/' );
update_option( 'woocommerce_currency', 'USD' );
update_option( 'woocommerce_default_country', 'US:CA' );
update_option( 'woocommerce_notify_low_stock_amount', 5 );
update_option( 'woocommerce_notify_no_stock_amount', 0 );
update_option( 'woocommerce_coming_soon', 'no' );
update_option( 'woocommerce_onboarding_profile', array( 'skipped' => true ) );
flush_rewrite_rules();

/* ------------------------------------------------------------------ REST API key (read-only) */

global $wpdb;
$consumer_key    = '__DEV_CK__';
$consumer_secret = '__DEV_CS__';
$table           = $wpdb->prefix . 'woocommerce_api_keys';
$wpdb->delete( $table, array( 'description' => 'woocommerce-mcp-server dev key (read)' ) );
$inserted = $wpdb->insert(
	$table,
	array(
		'user_id'         => 1,
		'description'     => 'woocommerce-mcp-server dev key (read)',
		'permissions'     => 'read',
		'consumer_key'    => wc_api_hash( $consumer_key ),
		'consumer_secret' => $consumer_secret,
		'truncated_key'   => substr( $consumer_key, -7 ),
	)
);
if ( ! $inserted ) {
	update_option( 'blogdescription', 'Seed error: could not create the API key: ' . $wpdb->last_error );
	return;
}

// The seed's result is shown in the site tagline (visible at /wp-json/) to make problems easy to spot.
try {

/* ------------------------------------------------------------------ categories */

$category_ids = array();
foreach ( array( 'Apparel', 'Accessories', 'Home & Kitchen', 'Stationery' ) as $name ) {
	$term = term_exists( $name, 'product_cat' );
	if ( ! $term ) {
		$term = wp_insert_term( $name, 'product_cat' );
	}
	$category_ids[ $name ] = (int) $term['term_id'];
}

/* ------------------------------------------------------------------ products */

// name, sku, category, regular price, sale price (or null), stock quantity
$simple_products = array(
	array( 'Classic Crew Sweatshirt', 'APP-SWT-01', 'Apparel', 48.00, null, 22 ),
	array( 'Everyday Hoodie', 'APP-HOD-01', 'Apparel', 62.00, 54.00, 3 ),
	array( 'Canvas Work Jacket', 'APP-JKT-01', 'Apparel', 120.00, null, 7 ),
	array( 'Wool Beanie', 'APP-BEA-01', 'Apparel', 24.00, null, 0 ),
	array( 'Leather Card Wallet', 'ACC-WAL-01', 'Accessories', 35.00, null, 40 ),
	array( 'Canvas Tote Bag', 'ACC-TOT-01', 'Accessories', 18.00, 14.00, 65 ),
	array( 'Steel Water Bottle', 'ACC-BOT-01', 'Accessories', 29.00, null, 2 ),
	array( 'Travel Backpack', 'ACC-BAG-01', 'Accessories', 89.00, null, 11 ),
	array( 'Ceramic Mug', 'HOM-MUG-01', 'Home & Kitchen', 16.00, null, 120 ),
	array( 'Pour-Over Coffee Set', 'HOM-COF-01', 'Home & Kitchen', 54.00, 45.00, 9 ),
	array( 'Linen Tea Towel (Set of 2)', 'HOM-TWL-01', 'Home & Kitchen', 19.00, null, 4 ),
	array( 'Oak Serving Board', 'HOM-BRD-01', 'Home & Kitchen', 42.00, null, 15 ),
	array( 'Soy Wax Candle', 'HOM-CND-01', 'Home & Kitchen', 22.00, null, 1 ),
	array( 'Dot Grid Notebook', 'STA-NTB-01', 'Stationery', 14.00, null, 80 ),
	array( 'Brass Pen', 'STA-PEN-01', 'Stationery', 38.00, null, 5 ),
	array( 'Desk Planner 2027', 'STA-PLN-01', 'Stationery', 26.00, 19.00, 33 ),
	array( 'Washi Tape Pack', 'STA-TAP-01', 'Stationery', 9.00, null, 0 ),
	array( 'Kraft Gift Wrap Roll', 'STA-WRP-01', 'Stationery', 12.00, null, 27 ),
);

$products = array();
foreach ( $simple_products as $row ) {
	list( $name, $sku, $category, $regular, $sale, $stock ) = $row;
	$existing = wc_get_product_id_by_sku( $sku );
	$product  = $existing ? wc_get_product( $existing ) : new WC_Product_Simple();
	$product->set_name( $name );
	$product->set_sku( $sku );
	$product->set_status( 'publish' );
	$product->set_category_ids( array( $category_ids[ $category ] ) );
	$product->set_regular_price( (string) $regular );
	$product->set_sale_price( null === $sale ? '' : (string) $sale );
	$product->set_manage_stock( true );
	$product->set_stock_quantity( $stock );
	$product->set_short_description( 'A made-up product for the demo store.' );
	$product->save();
	$products[] = $product;
}

// One variable product with sizes.
$tee_id = wc_get_product_id_by_sku( 'APP-TEE-01' );
if ( ! $tee_id ) {
	$attribute = new WC_Product_Attribute();
	$attribute->set_name( 'Size' );
	$attribute->set_options( array( 'S', 'M', 'L' ) );
	$attribute->set_visible( true );
	$attribute->set_variation( true );

	$tee = new WC_Product_Variable();
	$tee->set_name( 'Organic Cotton Tee' );
	$tee->set_sku( 'APP-TEE-01' );
	$tee->set_status( 'publish' );
	$tee->set_category_ids( array( $category_ids['Apparel'] ) );
	$tee->set_attributes( array( $attribute ) );
	$tee->set_short_description( 'A made-up product for the demo store.' );
	$tee_id = $tee->save();

	foreach ( array( 'S' => 12, 'M' => 4, 'L' => 0 ) as $size => $stock ) {
		$variation = new WC_Product_Variation();
		$variation->set_parent_id( $tee_id );
		$variation->set_attributes( array( 'size' => $size ) );
		$variation->set_sku( 'APP-TEE-01-' . $size );
		$variation->set_regular_price( '28' );
		$variation->set_manage_stock( true );
		$variation->set_stock_quantity( $stock );
		$variation->save();
	}
	WC_Product_Variable::sync( $tee_id );
}
$tee_variations = wc_get_product( $tee_id )->get_children();

/* ------------------------------------------------------------------ customers */

$first_names = array( 'Ava', 'Liam', 'Maya', 'Noah', 'Zara', 'Ethan', 'Priya', 'Lucas', 'Chloe', 'Omar', 'Hana', 'Felix', 'Isla', 'Ravi', 'Sofia', 'Leo' );
$last_names  = array( 'Turner', 'Nguyen', 'Patel', 'Schmidt', 'Okafor', 'Rossi', 'Kim', 'Silva', 'Brennan', 'Haddad' );
$places      = array(
	array( 'Portland', 'OR', '97201', 'US' ),
	array( 'Austin', 'TX', '73301', 'US' ),
	array( 'Leeds', '', 'LS1 4AP', 'GB' ),
	array( 'Kochi', 'KL', '682001', 'IN' ),
	array( 'Hamburg', '', '20095', 'DE' ),
	array( 'Brisbane', 'QLD', '4000', 'AU' ),
	array( 'Toronto', 'ON', 'M5H 2N2', 'CA' ),
);

$customers = array();
for ( $i = 0; $i < 16; $i++ ) {
	$first = $first_names[ $i ];
	$last  = $last_names[ $i % count( $last_names ) ];
	$email = strtolower( $first . '.' . $last ) . '@example.com';
	$place = $places[ $i % count( $places ) ];

	$user_id = email_exists( $email );
	if ( ! $user_id ) {
		$user_id = wc_create_new_customer( $email, strtolower( $first . $last ), wp_generate_password() );
	}
	$customer = new WC_Customer( $user_id );
	$customer->set_first_name( $first );
	$customer->set_last_name( $last );
	$address = array(
		'first_name' => $first,
		'last_name'  => $last,
		'address_1'  => ( 100 + $i * 7 ) . ' Example Street',
		'city'       => $place[0],
		'state'      => $place[1],
		'postcode'   => $place[2],
		'country'    => $place[3],
	);
	foreach ( $address as $key => $value ) {
		$customer->{"set_billing_$key"}( $value );
		$customer->{"set_shipping_$key"}( $value );
	}
	$customer->set_billing_email( $email );
	$customer->set_billing_phone( '+1-555-01' . str_pad( (string) ( 10 + $i ), 2, '0', STR_PAD_LEFT ) );
	$customer->save();
	$customers[] = $customer;
}

/* ------------------------------------------------------------------ orders */

$order_count = (int) wc_orders_count( 'completed' ) + (int) wc_orders_count( 'processing' );
if ( 0 === $order_count ) {
	// Weighted statuses: mostly completed.
	$statuses = array( 'completed', 'completed', 'completed', 'completed', 'completed', 'processing', 'processing', 'on-hold', 'pending', 'cancelled', 'failed' );
	$notes    = array(
		'Customer asked to hold shipping until Monday.',
		'Address confirmed by phone.',
		'Awaiting bank transfer before shipping.',
		'Gift message requested on packing slip.',
	);
	$now      = time();

	for ( $i = 0; $i < 42; $i++ ) {
		$customer = $customers[ mt_rand( 0, count( $customers ) - 1 ) ];
		$status   = $statuses[ mt_rand( 0, count( $statuses ) - 1 ) ];
		$created  = $now - mt_rand( 0, 59 ) * DAY_IN_SECONDS - mt_rand( 0, DAY_IN_SECONDS - 1 );

		$order = wc_create_order( array( 'customer_id' => $customer->get_id() ) );

		$lines = mt_rand( 1, 3 );
		for ( $l = 0; $l < $lines; $l++ ) {
			if ( 0 === mt_rand( 0, 5 ) && $tee_variations ) {
				$item_product = wc_get_product( $tee_variations[ mt_rand( 0, count( $tee_variations ) - 1 ) ] );
			} else {
				$item_product = $products[ mt_rand( 0, count( $products ) - 1 ) ];
			}
			$order->add_product( $item_product, mt_rand( 1, 3 ) );
		}

		foreach ( array( 'first_name', 'last_name', 'address_1', 'city', 'state', 'postcode', 'country' ) as $key ) {
			$order->{"set_billing_$key"}( $customer->{"get_billing_$key"}() );
			$order->{"set_shipping_$key"}( $customer->{"get_shipping_$key"}() );
		}
		$order->set_billing_email( $customer->get_billing_email() );
		$order->set_billing_phone( $customer->get_billing_phone() );
		$order->set_payment_method( 'on-hold' === $status ? 'bacs' : 'cod' );
		$order->set_payment_method_title( 'on-hold' === $status ? 'Direct bank transfer' : 'Cash on delivery' );
		if ( 0 === $i % 9 ) {
			$order->set_customer_note( 'Please gift wrap this order.' );
		}

		$order->calculate_totals();
		$order->set_status( $status );
		$order->set_date_created( $created );
		if ( in_array( $status, array( 'completed', 'processing' ), true ) ) {
			$order->set_date_paid( $created + HOUR_IN_SECONDS );
		}
		if ( 'completed' === $status ) {
			$order->set_date_completed( $created + 2 * DAY_IN_SECONDS );
		}
		$order->save();

		if ( 'on-hold' === $status ) {
			$order->add_order_note( $notes[2] );
		} elseif ( 0 === $i % 5 ) {
			$order->add_order_note( $notes[ mt_rand( 0, count( $notes ) - 1 ) ] );
		}

		// Fill the analytics tables now instead of waiting for background jobs.
		if ( class_exists( '\Automattic\WooCommerce\Internal\Admin\Schedulers\OrdersScheduler' ) ) {
			try {
				\Automattic\WooCommerce\Internal\Admin\Schedulers\OrdersScheduler::import( $order->get_id() );
			} catch ( Throwable $e ) {
				error_log( 'Analytics import failed for order ' . $order->get_id() . ': ' . $e->getMessage() );
			}
		}
	}
}

	$all_orders = wc_get_orders( array( 'limit' => -1, 'return' => 'ids', 'status' => array_keys( wc_get_order_statuses() ) ) );
	update_option(
		'blogdescription',
		sprintf( 'Demo store: %d products, %d customers, %d orders', count( $products ) + 1, count( $customers ), count( $all_orders ) )
	);
} catch ( Throwable $e ) {
	update_option( 'blogdescription', 'Seed error: ' . $e->getMessage() . ' (line ' . $e->getLine() . ')' );
}
