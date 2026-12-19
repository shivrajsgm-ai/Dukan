import crypto from 'node:crypto';
import type {
  AbuseReport,
  Announcement,
  Campaign,
  CompetitorObservation,
  Feedback,
  InventoryLog,
  Order,
  PaymentTransaction,
  Product,
  SecurityLog,
  Shop,
  User,
} from '../src/types.ts';
import { hashPassword } from './security.ts';

export interface StoredUser extends User {
  passwordHash: string;
}

export interface PlatformSettings {
  aiShoppingEnabled: boolean;
  aiMarketingEnabled: boolean;
  esewaEnabled: boolean;
  khaltiEnabled: boolean;
  codEnabled: boolean;
  maintenanceMode: boolean;
}

export interface DemoUsageMetrics {
  apiCallsToday: number;
  aiCallsToday: number;
  paymentVerificationsToday: number;
  failedAuthAttempts24h: number;
}

class DataStore {
  users: StoredUser[] = [];
  shops: Shop[] = [];
  products: Product[] = [];
  orders: Order[] = [];
  paymentTransactions: PaymentTransaction[] = [];
  campaigns: Campaign[] = [];
  feedback: Feedback[] = [];
  inventoryLogs: InventoryLog[] = [];
  competitorObservations: CompetitorObservation[] = [];
  securityLogs: SecurityLog[] = [];
  abuseReports: AbuseReport[] = [];
  announcements: Announcement[] = [];
  usage: DemoUsageMetrics = {
    apiCallsToday: 142,
    aiCallsToday: 28,
    paymentVerificationsToday: 14,
    failedAuthAttempts24h: 2,
  };
  platformSettings: PlatformSettings = {
    aiShoppingEnabled: true,
    aiMarketingEnabled: true,
    esewaEnabled: true,
    khaltiEnabled: true,
    codEnabled: true,
    maintenanceMode: false,
  };

  constructor() {
    this.seed();
  }

  private seed() {
    const now = new Date();
    const daysAgo = (d: number) => new Date(now.getTime() - d * 86400000).toISOString();

    this.users = [
      {
        id: 'usr_cust_1',
        name: 'Sita Sharma',
        email: 'customer@dukaanmitra.demo',
        passwordHash: hashPassword('CustomerDemo2026!'),
        role: 'customer',
        phone: '9841234567',
        city: 'Biratnagar',
        status: 'active',
        consentAiMemory: true,
        preferences: {
          language: 'roman_ne',
          preferredCategories: ['Grocery', 'Electronics'],
          budgetCeilingNpr: 2500,
        },
        createdAt: daysAgo(45),
      },
      {
        id: 'usr_shop_1',
        name: 'Ramesh Adhikari',
        email: 'shopkeeper@dukaanmitra.demo',
        passwordHash: hashPassword('ShopkeeperDemo2026!'),
        role: 'shopkeeper',
        shopId: 'shop_biratnagar',
        phone: '9852012345',
        city: 'Biratnagar',
        status: 'active',
        consentAiMemory: true,
        preferences: { language: 'auto', preferredCategories: ['Grocery'] },
        createdAt: daysAgo(90),
      },
      {
        id: 'usr_shop_2',
        name: 'Pratiksha Shrestha',
        email: 'kathmandu@dukaanmitra.demo',
        passwordHash: hashPassword('ShopkeeperDemo2026!'),
        role: 'shopkeeper',
        shopId: 'shop_kathmandu',
        phone: '9841998877',
        city: 'Kathmandu',
        status: 'active',
        consentAiMemory: true,
        preferences: { language: 'en', preferredCategories: ['Clothing'] },
        createdAt: daysAgo(72),
      },
      {
        id: 'usr_admin_1',
        name: 'Aarav Gurung',
        email: 'admin@dukaanmitra.demo',
        passwordHash: hashPassword('AdminDemo2026!'),
        role: 'super_admin',
        phone: '9801122334',
        city: 'Kathmandu',
        status: 'active',
        consentAiMemory: false,
        preferences: { language: 'en', preferredCategories: [] },
        createdAt: daysAgo(120),
      },
    ];

    this.shops = [
      {
        id: 'shop_biratnagar',
        publicQrToken: 'dm-qr-koshi-7f9a2c4e',
        feedbackQrToken: 'dm-fb-koshi-8b3d1f6a',
        ownerId: 'usr_shop_1',
        name: 'Koshi Bazaar Grocery',
        category: 'Grocery',
        city: 'Biratnagar',
        province: 'Koshi Province',
        address: 'Main Road, Traffic Chowk, Biratnagar-2',
        phone: '021-572140',
        description: 'Everyday Terai pantry staples, cold-pressed mustard oil, Ilam loose-leaf tea, and monsoon rain essentials delivered across Biratnagar.',
        heroImage: '/src/assets/images/shop_biratnagar_grocery_1797678946404.jpg',
        status: 'active',
        subscriptionTier: 'Growth',
        deliveryFeeNpr: 60,
        freeDeliveryThresholdNpr: 1500,
        paymentSettings: { esewaEnabled: true, khaltiEnabled: true, codEnabled: true },
        rating: 4.8,
        createdAt: daysAgo(90),
      },
      {
        id: 'shop_kathmandu',
        publicQrToken: 'dm-qr-aangan-4c1e9b2d',
        feedbackQrToken: 'dm-fb-aangan-5a7c3e8f',
        ownerId: 'usr_shop_2',
        name: 'Aangan Heritage Wear',
        category: 'Clothing',
        city: 'Kathmandu',
        province: 'Bagmati Province',
        address: 'Jhamsikhel Lane 3, Kathmandu',
        phone: '01-5523410',
        description: 'Contemporary cotton kurtas, Palpali Dhaka shawls, and breathable festive wear crafted for Dashain, Tihar, and everyday comfort.',
        heroImage: '/src/assets/images/shop_kathmandu_clothing_1797678949357.jpg',
        status: 'active',
        subscriptionTier: 'Pro',
        deliveryFeeNpr: 80,
        freeDeliveryThresholdNpr: 2500,
        paymentSettings: { esewaEnabled: true, khaltiEnabled: true, codEnabled: true },
        rating: 4.9,
        createdAt: daysAgo(72),
      },
      {
        id: 'shop_pokhara',
        publicQrToken: 'dm-qr-lakeside-2e8d6f1b',
        feedbackQrToken: 'dm-fb-lakeside-9c4a7b3e',
        ownerId: 'usr_shop_1',
        name: 'Lakeside Sound & Tech',
        category: 'Electronics',
        city: 'Pokhara',
        province: 'Gandaki Province',
        address: 'Chipledhunga Main Market, Pokhara',
        phone: '061-534219',
        description: 'Verified headphones, portable speakers, power banks, and study electronics with honest pricing and local warranty.',
        heroImage: '/src/assets/images/shop_pokhara_electronics_1797678948532.jpg',
        status: 'active',
        subscriptionTier: 'Growth',
        deliveryFeeNpr: 100,
        freeDeliveryThresholdNpr: 3000,
        paymentSettings: { esewaEnabled: true, khaltiEnabled: true, codEnabled: true },
        rating: 4.7,
        createdAt: daysAgo(60),
      },
      {
        id: 'shop_lalitpur',
        publicQrToken: 'dm-qr-patan-6b2f8d4a',
        feedbackQrToken: 'dm-fb-patan-3e9c1a5d',
        ownerId: 'usr_shop_2',
        name: 'Patan Mobile Hub',
        category: 'Mobile Accessories',
        city: 'Lalitpur',
        province: 'Bagmati Province',
        address: 'Lagankhel Bus Park Road, Lalitpur',
        phone: '01-5540982',
        description: 'Fast GaN chargers, braided USB-C cables, matte protective cases, tempered glass, and budget wireless earbuds.',
        heroImage: '/src/assets/images/shop_lalitpur_mobile_1797678948881.jpg',
        status: 'active',
        subscriptionTier: 'Free',
        deliveryFeeNpr: 70,
        freeDeliveryThresholdNpr: 1800,
        paymentSettings: { esewaEnabled: true, khaltiEnabled: true, codEnabled: true },
        rating: 4.6,
        createdAt: daysAgo(38),
      },
    ];

    this.products = [
      // Biratnagar Grocery
      {
        id: 'prod_groc_1',
        shopId: 'shop_biratnagar',
        name: 'Morang Jeera Masino Rice (5 kg)',
        sku: 'KBG-RICE-05',
        category: 'Grains & Staples',
        description: 'Aromatic local Morang mill Jeera Masino rice, cleaned and double-sealed for family kitchens.',
        imageUrl: '/src/assets/images/shop_biratnagar_grocery_1797678946404.jpg',
        priceNpr: 620,
        discountPriceNpr: 580,
        stock: 42,
        lowStockThreshold: 10,
        available: true,
        tags: ['rice', 'chamal', 'jeera masino', 'staples', 'daily'],
        soldCount: 84,
        updatedAt: daysAgo(1),
      },
      {
        id: 'prod_groc_2',
        shopId: 'shop_biratnagar',
        name: 'Cold-Pressed Mustard Oil (1 L)',
        sku: 'KBG-OIL-01',
        category: 'Cooking Oil',
        description: 'Pure ghani-pressed tori ko tel sourced from Eastern Terai farmers. Rich aroma for daily cooking and pickles.',
        imageUrl: '/src/assets/images/shop_biratnagar_grocery_1797678946404.jpg',
        priceNpr: 340,
        stock: 28,
        lowStockThreshold: 8,
        available: true,
        tags: ['oil', 'tori ko tel', 'mustard', 'cooking'],
        soldCount: 62,
        updatedAt: daysAgo(2),
      },
      {
        id: 'prod_groc_3',
        shopId: 'shop_biratnagar',
        name: 'Ilam Orthodox Gold Tea (250 g)',
        sku: 'KBG-TEA-250',
        category: 'Tea & Spices',
        description: 'First-flush loose-leaf orthodox tea harvested in Ilam hills with warm floral notes.',
        imageUrl: '/src/assets/images/shop_biratnagar_grocery_1797678946404.jpg',
        priceNpr: 450,
        discountPriceNpr: 410,
        stock: 6,
        lowStockThreshold: 10,
        available: true,
        tags: ['tea', 'chiya', 'ilam', 'gift', 'dashain'],
        soldCount: 49,
        updatedAt: daysAgo(1),
      },
      {
        id: 'prod_groc_4',
        shopId: 'shop_biratnagar',
        name: 'Compact Auto-Open Monsoon Umbrella',
        sku: 'KBG-RAIN-01',
        category: 'Monsoon Essentials',
        description: 'Wind-resistant 3-fold umbrella with UV coating and sturdy fiberglass ribs built for Biratnagar monsoon showers.',
        imageUrl: '/src/assets/images/shop_biratnagar_grocery_1797678946404.jpg',
        priceNpr: 680,
        discountPriceNpr: 595,
        stock: 7,
        lowStockThreshold: 8,
        available: true,
        tags: ['umbrella', 'chhata', 'rain', 'monsoon', 'biratnagar'],
        soldCount: 53,
        updatedAt: daysAgo(1),
      },
      {
        id: 'prod_groc_5',
        shopId: 'shop_biratnagar',
        name: 'Full-Length Waterproof Raincoat',
        sku: 'KBG-RAIN-02',
        category: 'Monsoon Essentials',
        description: 'Breathable seam-sealed hooded raincoat suited for scooter commuters and school drop-offs during heavy rain.',
        imageUrl: '/src/assets/images/shop_biratnagar_grocery_1797678946404.jpg',
        priceNpr: 1150,
        discountPriceNpr: 990,
        stock: 19,
        lowStockThreshold: 6,
        available: true,
        tags: ['raincoat', 'barsati', 'monsoon', 'rain'],
        soldCount: 31,
        updatedAt: daysAgo(3),
      },
      // Kathmandu Clothing
      {
        id: 'prod_clth_1',
        shopId: 'shop_kathmandu',
        name: 'Handwoven Organic Cotton Kurta',
        sku: 'AHW-KUR-01',
        category: 'Festive Wear',
        description: 'Minimalist ivory breathable cotton kurta tailored for Dashain gatherings, office Fridays, and warm valley afternoons.',
        imageUrl: '/src/assets/images/shop_kathmandu_clothing_1797678949357.jpg',
        priceNpr: 2450,
        discountPriceNpr: 2190,
        stock: 16,
        lowStockThreshold: 5,
        available: true,
        tags: ['kurta', 'cotton', 'dashain', 'festive', 'clothing'],
        soldCount: 39,
        updatedAt: daysAgo(2),
      },
      {
        id: 'prod_clth_2',
        shopId: 'shop_kathmandu',
        name: 'Palpali Dhaka Woven Shawl',
        sku: 'AHW-DHK-02',
        category: 'Shawls & Scarves',
        description: 'Authentic loom-woven Dhaka accent shawl ideal for Tihar gifting, Teej outfits, and cool evening wear.',
        imageUrl: '/src/assets/images/shop_kathmandu_clothing_1797678949357.jpg',
        priceNpr: 1650,
        stock: 22,
        lowStockThreshold: 6,
        available: true,
        tags: ['dhaka', 'shawl', 'tihar', 'teej', 'gift'],
        soldCount: 44,
        updatedAt: daysAgo(1),
      },
      {
        id: 'prod_clth_3',
        shopId: 'shop_kathmandu',
        name: 'Brushed Wool Winter Muffler',
        sku: 'AHW-WNT-03',
        category: 'Winter Collection',
        description: 'Soft charcoal wool-blend scarf crafted for Kathmandu winter mornings.',
        imageUrl: '/src/assets/images/shop_kathmandu_clothing_1797678949357.jpg',
        priceNpr: 980,
        stock: 4,
        lowStockThreshold: 6,
        available: true,
        tags: ['winter', 'scarf', 'muffler', 'warm'],
        soldCount: 12,
        updatedAt: daysAgo(10),
      },
      // Pokhara Electronics
      {
        id: 'prod_elec_1',
        shopId: 'shop_pokhara',
        name: 'SonicLite Wireless Over-Ear Headphones',
        sku: 'LST-HP-1850',
        category: 'Audio',
        description: 'Lightweight Bluetooth 5.3 over-ear headphones with 30-hour battery life, soft cushions, and crisp call microphone.',
        imageUrl: '/src/assets/images/shop_pokhara_electronics_1797678948532.jpg',
        priceNpr: 2150,
        discountPriceNpr: 1850,
        stock: 14,
        lowStockThreshold: 4,
        available: true,
        tags: ['headphones', 'wireless', 'bluetooth', 'audio', 'student', 'budget'],
        soldCount: 47,
        updatedAt: daysAgo(1),
      },
      {
        id: 'prod_elec_2',
        shopId: 'shop_pokhara',
        name: 'BassCore Wired Studio Headphones',
        sku: 'LST-HP-1350',
        category: 'Audio',
        description: 'Durable foldable 3.5mm headphones with clear mids for online classes, editing, and daily music.',
        imageUrl: '/src/assets/images/shop_pokhara_electronics_1797678948532.jpg',
        priceNpr: 1350,
        stock: 21,
        lowStockThreshold: 5,
        available: true,
        tags: ['headphones', 'wired', 'college', 'audio', 'budget'],
        soldCount: 33,
        updatedAt: daysAgo(2),
      },
      {
        id: 'prod_elec_3',
        shopId: 'shop_pokhara',
        name: 'TrailMini Portable Bluetooth Speaker',
        sku: 'LST-SPK-01',
        category: 'Audio',
        description: 'Compact IPX5 splash-resistant speaker engineered for lakeside picnics, home desks, and trekking trips.',
        imageUrl: '/src/assets/images/shop_pokhara_electronics_1797678948532.jpg',
        priceNpr: 2890,
        discountPriceNpr: 2590,
        stock: 9,
        lowStockThreshold: 4,
        available: true,
        tags: ['speaker', 'bluetooth', 'portable', 'audio'],
        soldCount: 28,
        updatedAt: daysAgo(3),
      },
      {
        id: 'prod_elec_4',
        shopId: 'shop_pokhara',
        name: 'PulseFit Smartwatch SE',
        sku: 'LST-SW-04',
        category: 'Wearables',
        description: 'Minimalist fitness watch with step tracking, heart-rate alerts, and 7-day battery backup.',
        imageUrl: '/src/assets/images/shop_pokhara_electronics_1797678948532.jpg',
        priceNpr: 4200,
        stock: 5,
        lowStockThreshold: 5,
        available: true,
        tags: ['watch', 'smartwatch', 'fitness', 'gift'],
        soldCount: 15,
        updatedAt: daysAgo(6),
      },
      // Lalitpur Mobile Accessories
      {
        id: 'prod_mob_1',
        shopId: 'shop_lalitpur',
        name: 'PodClear TWS Earbuds',
        sku: 'PMH-TWS-01',
        category: 'Audio Accessories',
        description: 'Compact wireless earbuds with pocket charging case, low-latency mode, and clear Nepali voice pickup.',
        imageUrl: '/src/assets/images/shop_lalitpur_mobile_1797678948881.jpg',
        priceNpr: 1790,
        discountPriceNpr: 1590,
        stock: 18,
        lowStockThreshold: 5,
        available: true,
        tags: ['earbuds', 'headphones', 'wireless', 'mobile', 'budget'],
        soldCount: 58,
        updatedAt: daysAgo(1),
      },
      {
        id: 'prod_mob_2',
        shopId: 'shop_lalitpur',
        name: '30W Compact GaN Fast Charger',
        sku: 'PMH-CHG-30',
        category: 'Charging',
        description: 'BIS-certified USB-C PD 30W charger compatible with modern Android and iOS smartphones.',
        imageUrl: '/src/assets/images/shop_lalitpur_mobile_1797678948881.jpg',
        priceNpr: 1250,
        stock: 32,
        lowStockThreshold: 8,
        available: true,
        tags: ['charger', 'usb-c', 'fast', 'gan', 'mobile'],
        soldCount: 71,
        updatedAt: daysAgo(2),
      },
      {
        id: 'prod_mob_3',
        shopId: 'shop_lalitpur',
        name: 'Braided 60W USB-C Cable (1.5 m)',
        sku: 'PMH-CBL-15',
        category: 'Charging',
        description: 'Tangle-free woven nylon charging and data cable with reinforced aluminum strain relief.',
        imageUrl: '/src/assets/images/shop_lalitpur_mobile_1797678948881.jpg',
        priceNpr: 490,
        discountPriceNpr: 420,
        stock: 46,
        lowStockThreshold: 12,
        available: true,
        tags: ['cable', 'usb-c', 'braided', 'charging'],
        soldCount: 92,
        updatedAt: daysAgo(1),
      },
      {
        id: 'prod_mob_4',
        shopId: 'shop_lalitpur',
        name: 'Matte Soft-Touch Silicone Phone Case',
        sku: 'PMH-CAS-01',
        category: 'Protection',
        description: 'Shock-absorbing microfiber-lined protective case in muted olive green.',
        imageUrl: '/src/assets/images/shop_lalitpur_mobile_1797678948881.jpg',
        priceNpr: 550,
        stock: 3,
        lowStockThreshold: 8,
        available: true,
        tags: ['case', 'cover', 'protection', 'mobile'],
        soldCount: 25,
        updatedAt: daysAgo(4),
      },
    ];

    this.orders = [
      {
        id: 'ord_1001',
        trackingId: 'DM-BRT-1001',
        shopId: 'shop_biratnagar',
        customerId: 'usr_cust_1',
        customerDetails: {
          name: 'Sita Sharma',
          phone: '9841234567',
          city: 'Biratnagar',
          address: 'Tinpaini Chowk, Ward 4',
        },
        items: [
          {
            productId: 'prod_groc_1',
            name: 'Morang Jeera Masino Rice (5 kg)',
            sku: 'KBG-RICE-05',
            unitPriceNpr: 580,
            quantity: 1,
            lineTotalNpr: 580,
          },
          {
            productId: 'prod_groc_4',
            name: 'Compact Auto-Open Monsoon Umbrella',
            sku: 'KBG-RAIN-01',
            unitPriceNpr: 595,
            quantity: 1,
            lineTotalNpr: 595,
          },
        ],
        subtotalNpr: 1175,
        deliveryFeeNpr: 60,
        totalNpr: 1235,
        status: 'delivered',
        paymentMethod: 'esewa',
        paymentStatus: 'paid',
        paymentTransactionId: 'tx_esewa_1001',
        gatewayRefId: 'ESW-REF-00081A',
        timeline: [
          { status: 'pending', note: 'Order placed via QR storefront', timestamp: daysAgo(5), actor: 'Customer' },
          { status: 'confirmed', note: 'Payment verified via eSewa ePay v2 (ESW-REF-00081A)', timestamp: daysAgo(5), actor: 'Payment Verifier' },
          { status: 'processing', note: 'Packed at Koshi Bazaar Grocery', timestamp: daysAgo(4), actor: 'Ramesh Adhikari' },
          { status: 'delivered', note: 'Delivered to Tinpaini Chowk', timestamp: daysAgo(3), actor: 'Rider' },
        ],
        createdAt: daysAgo(5),
        updatedAt: daysAgo(3),
      },
      {
        id: 'ord_1002',
        trackingId: 'DM-PKR-1002',
        shopId: 'shop_pokhara',
        customerId: 'usr_cust_1',
        customerDetails: {
          name: 'Nabin Thapa',
          phone: '9808765432',
          city: 'Pokhara',
          address: 'Lakeside Road, Hallan Chowk',
        },
        items: [
          {
            productId: 'prod_elec_1',
            name: 'SonicLite Wireless Over-Ear Headphones',
            sku: 'LST-HP-1850',
            unitPriceNpr: 1850,
            quantity: 1,
            lineTotalNpr: 1850,
          },
        ],
        subtotalNpr: 1850,
        deliveryFeeNpr: 100,
        totalNpr: 1950,
        status: 'shipped',
        paymentMethod: 'khalti',
        paymentStatus: 'paid',
        paymentTransactionId: 'tx_khalti_1002',
        gatewayRefId: 'KHL-TXN-79241B',
        timeline: [
          { status: 'pending', note: 'Order created through AI Assistant recommendation', timestamp: daysAgo(2), actor: 'Customer' },
          { status: 'confirmed', note: 'Verified via Khalti lookup API (KHL-TXN-79241B)', timestamp: daysAgo(2), actor: 'Payment Verifier' },
          { status: 'shipped', note: 'Out for delivery in Lakeside area', timestamp: daysAgo(1), actor: 'Lakeside Dispatch' },
        ],
        createdAt: daysAgo(2),
        updatedAt: daysAgo(1),
      },
      {
        id: 'ord_1003',
        trackingId: 'DM-BRT-1003',
        shopId: 'shop_biratnagar',
        customerId: 'usr_cust_1',
        customerDetails: {
          name: 'Bikash Mandal',
          phone: '9817345612',
          city: 'Biratnagar',
          address: 'Rani Border Road, Ward 15',
        },
        items: [
          {
            productId: 'prod_groc_3',
            name: 'Ilam Orthodox Gold Tea (250 g)',
            sku: 'KBG-TEA-250',
            unitPriceNpr: 410,
            quantity: 2,
            lineTotalNpr: 820,
          },
        ],
        subtotalNpr: 820,
        deliveryFeeNpr: 60,
        totalNpr: 880,
        status: 'pending',
        paymentMethod: 'cod',
        paymentStatus: 'unpaid',
        timeline: [
          { status: 'pending', note: 'Cash on Delivery order awaiting shopkeeper confirmation', timestamp: daysAgo(1), actor: 'Customer' },
        ],
        createdAt: daysAgo(1),
        updatedAt: daysAgo(1),
      },
    ];

    this.paymentTransactions = [
      {
        id: 'tx_esewa_1001',
        orderId: 'ord_1001',
        trackingId: 'DM-BRT-1001',
        shopId: 'shop_biratnagar',
        customerId: 'usr_cust_1',
        gateway: 'esewa',
        mode: 'sandbox',
        amountNpr: 1235,
        amountPaisa: 123500,
        transactionUuid: 'DM-ESW-1001-9A2F',
        gatewayRefId: 'ESW-REF-00081A',
        status: 'completed',
        signatureVerified: true,
        serverVerified: true,
        verificationTokenHash: '9c8a4f2d1e0b7a6c5d4e3f2a1b0c9d8e',
        attempts: 1,
        createdAt: daysAgo(5),
        updatedAt: daysAgo(5),
        verifiedAt: daysAgo(5),
      },
      {
        id: 'tx_khalti_1002',
        orderId: 'ord_1002',
        trackingId: 'DM-PKR-1002',
        shopId: 'shop_pokhara',
        customerId: 'usr_cust_1',
        gateway: 'khalti',
        mode: 'sandbox',
        amountNpr: 1950,
        amountPaisa: 195000,
        transactionUuid: 'DM-KHL-1002-3C7D',
        pidx: 'khl_pidx_demo_79241b',
        gatewayRefId: 'KHL-TXN-79241B',
        status: 'completed',
        signatureVerified: true,
        serverVerified: true,
        verificationTokenHash: '4f1e2d3c9b8a7f6e5d4c3b2a1908f7e6',
        attempts: 1,
        createdAt: daysAgo(2),
        updatedAt: daysAgo(2),
        verifiedAt: daysAgo(2),
      },
    ];

    this.campaigns = [
      {
        id: 'camp_1',
        shopId: 'shop_biratnagar',
        title: 'Biratnagar Monsoon Readiness Bundle',
        occasion: 'Monsoon Season',
        channel: 'Facebook',
        language: 'mixed',
        tone: 'Warm Local',
        headline: 'Biratnagar ko barsa ma ready hunu hos!',
        bodyCopy:
          'Pani pardai cha? Koshi Bazaar Grocery ma Compact Auto-Open Umbrella ra Full-Length Raincoat ahile special discount ma upalabdha cha. Home delivery available across Traffic Chowk, Tinpaini, and Rani. Order directly via our QR link and pay safely with eSewa or Khalti.',
        offerSummary: 'Umbrella NPR 595 (was 680) · Raincoat NPR 990 (was 1,150)',
        status: 'active',
        createdAt: daysAgo(4),
      },
      {
        id: 'camp_2',
        shopId: 'shop_kathmandu',
        title: 'Dashain & Tihar Heritage Gift Edit',
        occasion: 'Dashain & Tihar',
        channel: 'Instagram',
        language: 'en',
        tone: 'Minimal Editorial',
        headline: 'Quiet craftsmanship for festive mornings.',
        bodyCopy:
          'Pair our breathable organic cotton kurta with a loom-woven Palpali Dhaka shawl. Limited festive stock available in Jhamsikhel and online with instant Khalti or eSewa checkout.',
        offerSummary: 'Cotton Kurta NPR 2,190 · Free valley delivery over NPR 2,500',
        status: 'draft',
        createdAt: daysAgo(6),
      },
    ];

    this.feedback = [
      {
        id: 'fb_1',
        shopId: 'shop_biratnagar',
        orderId: 'ord_1001',
        customerId: 'usr_cust_1',
        customerName: 'Sita Sharma',
        rating: 5,
        type: 'feedback',
        message: 'Chamal ra umbrella duitai ramro quality ko thiyo. eSewa payment instantly verify bhayo ra delivery time ma aayo.',
        aiCategory: 'Delivery',
        aiSentiment: 'positive',
        aiSummary: 'Strong satisfaction with product quality, eSewa confirmation speed, and punctual delivery.',
        createdAt: daysAgo(3),
      },
      {
        id: 'fb_2',
        shopId: 'shop_biratnagar',
        customerName: 'Hari Prasad',
        rating: 3,
        type: 'suggestion',
        message: 'Ilam tea pack frequently goes out of stock during weekends. Please keep larger 500g packs available.',
        aiCategory: 'Availability',
        aiSentiment: 'neutral',
        aiSummary: 'Repeat request to restock Ilam tea and introduce 500g pack size.',
        createdAt: daysAgo(7),
      },
      {
        id: 'fb_3',
        shopId: 'shop_pokhara',
        orderId: 'ord_1002',
        customerName: 'Nabin Thapa',
        rating: 4,
        type: 'feedback',
        message: 'Headphones sound crisp for under 2000 NPR. Packaging could include a small pouch for travel.',
        aiCategory: 'Product quality',
        aiSentiment: 'positive',
        aiSummary: 'Good value-to-sound ratio; customer suggests adding a carry pouch.',
        createdAt: daysAgo(1),
      },
    ];

    this.inventoryLogs = [
      {
        id: 'inv_1',
        shopId: 'shop_biratnagar',
        productId: 'prod_groc_4',
        productName: 'Compact Auto-Open Monsoon Umbrella',
        delta: -1,
        previousStock: 8,
        newStock: 7,
        reason: 'Order DM-BRT-1001 settled via eSewa',
        actor: 'Payment Verifier',
        timestamp: daysAgo(5),
      },
      {
        id: 'inv_2',
        shopId: 'shop_biratnagar',
        productId: 'prod_groc_3',
        productName: 'Ilam Orthodox Gold Tea (250 g)',
        delta: 12,
        previousStock: 0,
        newStock: 12,
        reason: 'Weekly restock from Ilam distributor',
        actor: 'Ramesh Adhikari',
        timestamp: daysAgo(9),
      },
    ];

    this.competitorObservations = [
      {
        id: 'comp_1',
        shopId: 'shop_biratnagar',
        competitorName: 'Main Road Mart (Public Flyer)',
        sourceLabel: 'Publicly advertised storefront banner',
        productName: 'Jeera Masino Rice (5 kg)',
        advertisedPriceNpr: 610,
        publicPromotion: 'No delivery discount listed',
        positioningNote: 'Koshi Bazaar is NPR 30 lower on promotional pricing and offers QR ordering.',
        observedDate: daysAgo(3),
      },
      {
        id: 'comp_2',
        shopId: 'shop_biratnagar',
        competitorName: 'Terai General Store (Public Page)',
        sourceLabel: 'Public social media post',
        productName: 'Standard Folding Umbrella',
        advertisedPriceNpr: 650,
        publicPromotion: 'Buy 2 get 5% off advertised publicly',
        positioningNote: 'Opportunity to highlight single-unit discount + fast eSewa/Khalti checkout.',
        observedDate: daysAgo(5),
      },
      {
        id: 'comp_3',
        shopId: 'shop_pokhara',
        competitorName: 'Mahendrapool Audio Point',
        sourceLabel: 'Public window price tag',
        productName: 'Entry Bluetooth Headphones',
        advertisedPriceNpr: 2200,
        publicPromotion: '1-month store exchange',
        positioningNote: 'Lakeside Sound & Tech leads on value under the NPR 2,000 student budget.',
        observedDate: daysAgo(4),
      },
    ];

    this.securityLogs = [
      {
        id: 'sec_1',
        severity: 'info',
        event: 'PAYMENT_VERIFIED',
        actor: 'usr_cust_1',
        detail: 'eSewa ePay v2 signature & status verified for DM-BRT-1001 (NPR 1,235).',
        timestamp: daysAgo(5),
      },
      {
        id: 'sec_2',
        severity: 'info',
        event: 'PAYMENT_VERIFIED',
        actor: 'usr_cust_1',
        detail: 'Khalti lookup verified Completed status for DM-PKR-1002 (195000 paisa).',
        timestamp: daysAgo(2),
      },
      {
        id: 'sec_3',
        severity: 'warning',
        event: 'AUTH_FAILURE',
        actor: 'unknown@example.com',
        ip: '203.78.165.12',
        detail: 'Invalid credentials submitted on /api/auth/login (attempt 1).',
        timestamp: daysAgo(1),
      },
    ];

    this.abuseReports = [
      {
        id: 'ab_1',
        shopId: 'shop_lalitpur',
        reporter: 'Community Review',
        category: 'Pricing discrepancy inquiry',
        description: 'Automated check flagged temporary discount mismatch; reviewed and resolved by shopkeeper.',
        status: 'resolved',
        createdAt: daysAgo(8),
      },
    ];

    this.announcements = [
      {
        id: 'ann_1',
        title: 'eSewa ePay v2 and Khalti ePayment v2 Ready',
        body: 'Shops can now verify digital payments server-side with HMAC-SHA256 signatures and lookup API checks before confirming fulfillment.',
        audience: 'all',
        active: true,
        createdAt: daysAgo(2),
      },
      {
        id: 'ann_2',
        title: 'Monsoon Campaign Templates Updated',
        body: 'Generate Nepali, Roman Nepali, or English seasonal campaigns tailored to your local inventory in the Marketing workspace.',
        audience: 'shopkeepers',
        active: true,
        createdAt: daysAgo(5),
      },
    ];
  }

  publicUser(user: StoredUser): User {
    const { passwordHash: _omitted, ...safe } = user;
    return safe;
  }

  newId(prefix: string): string {
    return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
  }

  newTrackingId(city: string): string {
    const cityCode = city.slice(0, 3).toUpperCase().replace(/[^A-Z]/g, 'N');
    const suffix = crypto.randomInt(1000, 9999);
    const tag = crypto.randomBytes(1).toString('hex').toUpperCase();
    return `DM-${cityCode}-${suffix}${tag}`;
  }

  newQrToken(prefix: 'qr' | 'fb', slug: string): string {
    const safeSlug = slug.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || 'shop';
    return `dm-${prefix}-${safeSlug}-${crypto.randomBytes(5).toString('hex')}`;
  }

  addSecurityLog(entry: Omit<SecurityLog, 'id' | 'timestamp'>): SecurityLog {
    const log: SecurityLog = {
      ...entry,
      id: this.newId('sec'),
      timestamp: new Date().toISOString(),
    };
    this.securityLogs.unshift(log);
    if (this.securityLogs.length > 250) {
      this.securityLogs.length = 250;
    }
    return log;
  }

  effectiveUnitPrice(product: Product): number {
    if (
      typeof product.discountPriceNpr === 'number' &&
      product.discountPriceNpr > 0 &&
      product.discountPriceNpr < product.priceNpr
    ) {
      return product.discountPriceNpr;
    }
    return product.priceNpr;
  }

  buildAuthoritativeOrder(params: {
    shop: Shop;
    customerId: string;
    customerDetails: Order['customerDetails'];
    requestedItems: Array<{ productId: string; quantity: number }>;
    paymentMethod: Order['paymentMethod'];
  }): { order?: Order; error?: string } {
    if (!params.requestedItems || params.requestedItems.length === 0) {
      return { error: 'Cart must contain at least one product.' };
    }
    const items: Order['items'] = [];
    let subtotalNpr = 0;

    for (const reqItem of params.requestedItems) {
      const qty = Math.floor(Number(reqItem.quantity));
      if (!Number.isFinite(qty) || qty < 1 || qty > 99) {
        return { error: 'Item quantity must be between 1 and 99.' };
      }
      const product = this.products.find(
        (p) => p.id === reqItem.productId && p.shopId === params.shop.id,
      );
      if (!product) {
        return { error: 'One or more products were not found in this shop.' };
      }
      if (!product.available || product.stock < qty) {
        return {
          error: `Insufficient stock for ${product.name}. Only ${product.stock} available.`,
        };
      }
      const unitPriceNpr = this.effectiveUnitPrice(product);
      const lineTotalNpr = unitPriceNpr * qty;
      subtotalNpr += lineTotalNpr;
      items.push({
        productId: product.id,
        name: product.name,
        sku: product.sku,
        unitPriceNpr,
        quantity: qty,
        lineTotalNpr,
      });
    }

    const deliveryFeeNpr =
      subtotalNpr >= params.shop.freeDeliveryThresholdNpr ? 0 : params.shop.deliveryFeeNpr;
    const totalNpr = subtotalNpr + deliveryFeeNpr;
    const now = new Date().toISOString();

    const order: Order = {
      id: this.newId('ord'),
      trackingId: this.newTrackingId(params.shop.city),
      shopId: params.shop.id,
      customerId: params.customerId,
      customerDetails: params.customerDetails,
      items,
      subtotalNpr,
      deliveryFeeNpr,
      totalNpr,
      status: 'pending',
      paymentMethod: params.paymentMethod,
      paymentStatus: params.paymentMethod === 'cod' ? 'unpaid' : 'pending',
      timeline: [
        {
          status: 'pending',
          note:
            params.paymentMethod === 'cod'
              ? 'Order placed with Cash on Delivery'
              : `Order created — awaiting ${params.paymentMethod === 'esewa' ? 'eSewa ePay v2' : 'Khalti ePayment v2'} verification`,
          timestamp: now,
          actor: params.customerDetails.name,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    return { order };
  }
}

export const db = new DataStore();
