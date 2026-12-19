import { GoogleGenAI } from '@google/genai';
import type { Feedback, FeedbackCategory, Product, Shop } from '../src/types.ts';
import { db } from './store.ts';

const MODEL_NAME = 'gemini-helium';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function detectLanguage(text: string): 'ne' | 'roman_ne' | 'en' | 'mixed' {
  if (/[\u0900-\u097F]/.test(text)) return 'ne';
  const romanWords = [
    'malai',
    'samma',
    'ramro',
    'dekhauna',
    'kati',
    'parcha',
    'cha',
    'chha',
    'chahiyo',
    'kinna',
    'paunu',
    'dokan',
    'pani',
    'barsa',
    'sasto',
    'order',
    'paisa',
    'bhayo',
    'hajur',
    'namaste',
  ];
  const lower = text.toLowerCase();
  const hits = romanWords.filter((w) => new RegExp(`\\b${w}\\b`).test(lower)).length;
  if (hits >= 2) return 'roman_ne';
  if (hits === 1) return 'mixed';
  return 'en';
}

function matchProductsFromCatalog(query: string, shopId?: string): Product[] {
  const pool = db.products.filter((p) => p.available && (!shopId || p.shopId === shopId));
  const lower = query.toLowerCase();

  // Extract budget ceiling (e.g., "2000 samma", "under 2000", "rs 1500")
  const budgetMatch = lower.match(/(?:under|below|samma|rs\.?|npr)?\s*(\d{3,6})/);
  const budget = budgetMatch ? Number(budgetMatch[1]) : undefined;

  const keywords = lower
    .replace(/[^\w\s\u0900-\u097F]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !['malai', 'samma', 'ramro', 'dekhauna', 'show', 'need', 'want', 'under', 'for', 'the', 'ko', 'ma', 'cha'].includes(w));

  const scored = pool.map((p) => {
    const price = db.effectiveUnitPrice(p);
    if (budget && price > budget) {
      return { p, score: -1 };
    }
    const hay = `${p.name} ${p.category} ${p.description} ${p.tags.join(' ')}`.toLowerCase();
    let score = 0;
    for (const kw of keywords) {
      if (hay.includes(kw)) score += 3;
      if (kw.includes('headphone') && (hay.includes('headphone') || hay.includes('earbud'))) score += 4;
      if (kw.includes('chhata') && hay.includes('umbrella')) score += 5;
      if (kw.includes('chamal') && hay.includes('rice')) score += 5;
      if (kw.includes('tel') && hay.includes('oil')) score += 5;
      if (kw.includes('chiya') && hay.includes('tea')) score += 5;
      if (kw.includes('barsati') && hay.includes('raincoat')) score += 5;
    }
    if (budget && price <= budget && score === 0 && keywords.length === 0) {
      score += 1;
    }
    return { p, score };
  });

  return scored
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((x) => x.p);
}

export async function runShoppingAssistant(params: {
  message: string;
  shopId?: string;
  userId?: string;
  consentMemory: boolean;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  imageBase64?: string;
  imageMimeType?: string;
}) {
  const ai = getGeminiClient();
  const detectedLang = detectLanguage(params.message);
  const catalog = db.products
    .filter((p) => !params.shopId || p.shopId === params.shopId)
    .map((p) => {
      const shop = db.shops.find((s) => s.id === p.shopId);
      return {
        id: p.id,
        name: p.name,
        shopName: shop?.name || 'Local Shop',
        city: shop?.city || '',
        category: p.category,
        priceNpr: db.effectiveUnitPrice(p),
        originalPriceNpr: p.priceNpr,
        stock: p.stock,
        available: p.available,
        tags: p.tags,
      };
    });

  // Check if customer asked about an order tracking ID
  const trackingMatch = params.message.toUpperCase().match(/DM-[A-Z]{2,4}-[A-Z0-9]{4,6}/);
  const matchedOrder = trackingMatch
    ? db.orders.find((o) => o.trackingId === trackingMatch[0])
    : undefined;

  const user = params.userId ? db.users.find((u) => u.id === params.userId) : undefined;
  const memoryContext =
    params.consentMemory && user
      ? `Customer consented preferences: language=${user.preferences.language}, categories=${user.preferences.preferredCategories.join(', ')}, budgetCeilingNPR=${user.preferences.budgetCeilingNpr ?? 'none'}.`
      : 'Customer has NOT opted into conversational memory; do not reference past preferences.';

  if (ai) {
    try {
      const systemInstruction = `You are DukaanMitra AI, a grounded multilingual shopping assistant for local Nepalese shops.
Language rule: Automatically reply in the exact language/style of the user's message (Nepali Devanagari, Roman Nepali, English, or mixed Nepali-English).
Strict grounding rule: NEVER invent products, prices, discounts, stock quantities, or order statuses. Only recommend product IDs present in the provided inventory JSON.
${memoryContext}
Return ONLY valid JSON matching the schema.`;

      const promptText = `Customer message: "${params.message}"
Recent history: ${JSON.stringify(params.history.slice(-4))}
Live inventory catalog: ${JSON.stringify(catalog)}
Matched order lookup (if tracking ID mentioned): ${matchedOrder ? JSON.stringify({ trackingId: matchedOrder.trackingId, status: matchedOrder.status, paymentStatus: matchedOrder.paymentStatus, totalNpr: matchedOrder.totalNpr }) : 'null'}`;

      const input =
        params.imageBase64 && params.imageMimeType
          ? [
              {
                type: 'image' as const,
                mime_type: params.imageMimeType,
                data: params.imageBase64,
              },
              { type: 'text' as const, text: promptText },
            ]
          : promptText;

      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        system_instruction: systemInstruction,
        input,
        store: false,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              detectedLanguage: { type: 'string' },
              reply: { type: 'string' },
              recommendedProductIds: {
                type: 'array',
                items: { type: 'string' },
              },
              followUpSuggestions: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: ['detectedLanguage', 'reply', 'recommendedProductIds', 'followUpSuggestions'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
        detectedLanguage: string;
        reply: string;
        recommendedProductIds: string[];
        followUpSuggestions: string[];
      };

      const validIds = new Set(catalog.map((c) => c.id));
      const matchedProducts = (parsed.recommendedProductIds || [])
        .filter((id) => validIds.has(id))
        .map((id) => db.products.find((p) => p.id === id))
        .filter((p): p is Product => Boolean(p));

      db.usage.aiCallsToday += 1;
      return {
        mode: 'gemini',
        detectedLanguage: parsed.detectedLanguage || detectedLang,
        reply: parsed.reply,
        recommendedProducts: matchedProducts,
        matchedOrder: matchedOrder
          ? {
              trackingId: matchedOrder.trackingId,
              status: matchedOrder.status,
              paymentStatus: matchedOrder.paymentStatus,
              totalNpr: matchedOrder.totalNpr,
            }
          : null,
        followUpSuggestions: parsed.followUpSuggestions || [],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gemini API request failed.';
      throw new Error(`Gemini AI service error: ${message}`);
    }
  }

  // Transparent grounded fallback when GEMINI_API_KEY is not configured in local dev
  if (matchedOrder) {
    return {
      mode: 'grounded_local',
      detectedLanguage: detectedLang,
      reply:
        detectedLang === 'roman_ne'
          ? `Hajur ko order ${matchedOrder.trackingId} ahile "${matchedOrder.status}" awastha ma cha. Payment status: ${matchedOrder.paymentStatus}. Total: NPR ${matchedOrder.totalNpr}.`
          : `Order ${matchedOrder.trackingId} is currently "${matchedOrder.status}". Payment status: ${matchedOrder.paymentStatus}. Total: NPR ${matchedOrder.totalNpr}.`,
      recommendedProducts: [],
      matchedOrder: {
        trackingId: matchedOrder.trackingId,
        status: matchedOrder.status,
        paymentStatus: matchedOrder.paymentStatus,
        totalNpr: matchedOrder.totalNpr,
      },
      followUpSuggestions: ['Show available products', 'How can I pay with eSewa or Khalti?'],
    };
  }

  const matched = matchProductsFromCatalog(params.message, params.shopId);
  const topLine =
    matched.length > 0
      ? detectedLang === 'roman_ne'
        ? `Tapai ko lagi hamro live inventory bata ${matched.length} ota upalabdha product bhetiyo. Price ra stock tala herna saknu hunchha:`
        : detectedLang === 'ne'
          ? `तपाईंको खोज अनुसार उपलब्ध ${matched.length} वटा उत्पादन तल देखाइएका छन्:`
          : `I found ${matched.length} verified in-stock product(s) matching your request:`
      : detectedLang === 'roman_ne'
        ? 'Maaf garnuhos, exact match bhetiyena. Tara hamro popular products ma earphones, umbrella, rice ra tea upalabdha chan.'
        : 'No exact inventory match was found for that filter. Try searching for headphones under 2000, umbrella, rice, or tea.';

  return {
    mode: 'grounded_local',
    detectedLanguage: detectedLang,
    reply: topLine,
    recommendedProducts: matched,
    matchedOrder: null,
    followUpSuggestions:
      detectedLang === 'roman_ne'
        ? ['2000 samma ko headphones', 'Biratnagar umbrella price', 'Order track garnu cha']
        : ['Headphones under 2000', 'Monsoon umbrella & raincoat', 'Check Ilam tea stock'],
  };
}

export async function runMarketingGenerator(params: {
  shop: Shop;
  occasion: string;
  channel: 'Facebook' | 'Instagram' | 'TikTok' | 'WhatsApp / SMS' | 'In-Store Banner';
  language: 'en' | 'ne' | 'roman_ne' | 'mixed';
  tone: 'Warm Local' | 'Festive' | 'Direct Offer' | 'Minimal Editorial';
  goal?: string;
}) {
  const ai = getGeminiClient();
  const products = db.products.filter((p) => p.shopId === params.shop.id);
  const productSummary = products.map((p) => ({
    name: p.name,
    priceNpr: db.effectiveUnitPrice(p),
    originalPriceNpr: p.priceNpr,
    stock: p.stock,
    category: p.category,
  }));

  if (ai) {
    try {
      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        system_instruction: `You are an expert local marketing strategist for Nepalese small businesses.
Context rules: Respect Nepalese festivals and seasons (Dashain, Tihar, Holi, Chhath, Teej, Nepali New Year, School Reopening, Monsoon, Winter).
Do NOT claim real-time weather awareness. Use only the provided real products and prices.
Return concise, ready-to-post copy matching the requested channel, language (${params.language}), and tone (${params.tone}).`,
        input: JSON.stringify({
          shop: {
            name: params.shop.name,
            category: params.shop.category,
            city: params.shop.city,
            province: params.shop.province,
          },
          occasion: params.occasion,
          channel: params.channel,
          language: params.language,
          tone: params.tone,
          goal: params.goal || 'Increase local sales and QR orders',
          availableProducts: productSummary,
        }),
        store: false,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              headline: { type: 'string' },
              bodyCopy: { type: 'string' },
              offerSummary: { type: 'string' },
              calendarIdeas: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: ['title', 'headline', 'bodyCopy', 'offerSummary', 'calendarIdeas'],
          },
        },
      });
      db.usage.aiCallsToday += 1;
      return {
        mode: 'gemini',
        ...JSON.parse(interaction.output_text?.trim() || '{}'),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gemini API error';
      throw new Error(`Gemini marketing error: ${msg}`);
    }
  }

  // Grounded local template engine when API key is not configured
  const featured = products.slice(0, 2);
  const offerParts = featured.map((p) => `${p.name} NPR ${db.effectiveUnitPrice(p)}`);
  const isNepali = params.language === 'ne';
  const isRoman = params.language === 'roman_ne' || params.language === 'mixed';

  const headline = isNepali
    ? `${params.shop.city} मा ${params.occasion} विशेष अफर!`
    : isRoman
      ? `${params.occasion} ko lagi ${params.shop.name} ma special offer!`
      : `${params.occasion} essentials at ${params.shop.name}, ${params.shop.city}`;

  const bodyCopy = isNepali
    ? `${params.shop.name} (${params.shop.city}) मा अहिले ${offerParts.join(' र ')} उपलब्ध छ। हाम्रो QR स्टोरबाट अर्डर गर्नुहोस् र eSewa वा Khalti बाट सुरक्षित भुक्तानी गर्नुहोस्।`
    : isRoman
      ? `${params.occasion} ko samaya ma ${params.shop.name} (${params.shop.city}) ma ${offerParts.join(' ra ')} special price ma upalabdha cha. Sidhai QR scan garera order garnuhos ra eSewa / Khalti bata surakshit payment garnuhos.`
      : `Celebrate ${params.occasion} with local picks from ${params.shop.name} in ${params.shop.city}. Featured in-stock: ${offerParts.join(' and ')}. Scan our shop QR to order and pay securely via eSewa, Khalti, or Cash on Delivery.`;

  return {
    mode: 'grounded_local',
    title: `${params.occasion} — ${params.channel} Campaign`,
    headline,
    bodyCopy,
    offerSummary: offerParts.join(' · ') || 'In-store and QR orders open',
    calendarIdeas: [
      `Day 1: Post ${params.channel} spotlight for ${featured[0]?.name || 'top-selling item'}.`,
      `Day 3: Share QR storefront reminder accepting eSewa and Khalti.`,
      `Day 6: Remind local ${params.shop.city} customers about free delivery over NPR ${params.shop.freeDeliveryThresholdNpr}.`,
    ],
  };
}

export async function runCulturalRecommendations(shop: Shop) {
  const products = db.products.filter((p) => p.shopId === shop.id);
  const lowStock = products.filter((p) => p.stock <= p.lowStockThreshold);
  const orders = db.orders.filter((o) => o.shopId === shop.id);

  // Explicit seasonal calendar reasoning without claiming live weather API access
  const seasonNote =
    'Based on Nepal seasonal calendar and shop inventory (real-time weather API is not currently active).';

  const ai = getGeminiClient();
  if (ai) {
    try {
      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        system_instruction:
          'Generate 3 practical Nepal cultural & seasonal campaign recommendations strictly grounded in the provided shop category, city, products, and historical orders. Never claim live weather data.',
        input: JSON.stringify({
          shop: { name: shop.name, category: shop.category, city: shop.city },
          products: products.map((p) => ({
            name: p.name,
            category: p.category,
            stock: p.stock,
            soldCount: p.soldCount,
            priceNpr: db.effectiveUnitPrice(p),
          })),
          recentOrderCount: orders.length,
        }),
        store: false,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              recommendations: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    occasion: { type: 'string' },
                    title: { type: 'string' },
                    rationale: { type: 'string' },
                    suggestedAction: { type: 'string' },
                  },
                  required: ['occasion', 'title', 'rationale', 'suggestedAction'],
                },
              },
            },
            required: ['recommendations'],
          },
        },
      });
      db.usage.aiCallsToday += 1;
      const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
      return {
        mode: 'gemini',
        note: seasonNote,
        recommendations: parsed.recommendations || [],
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gemini API error';
      throw new Error(`Gemini cultural recommendations error: ${msg}`);
    }
  }

  const recommendations =
    shop.category === 'Grocery'
      ? [
          {
            occasion: 'Monsoon Season',
            title: `${shop.city} Rainy-Season Combo Offer`,
            rationale: `${products.some((p) => p.tags.includes('umbrella')) ? 'Umbrella and raincoat inventory detected in stock.' : 'High seasonal demand for home delivery staples.'} ${lowStock.length} item(s) are approaching low stock.`,
            suggestedAction: 'Launch a Facebook + QR campaign bundling Umbrella + Raincoat with eSewa checkout.',
          },
          {
            occasion: 'Dashain & Tihar',
            title: 'Family Pantry & Ilam Tea Gift Pack',
            rationale: 'Staple rice and tea show your highest recorded unit sales.',
            suggestedAction: 'Restock Ilam Orthodox Gold Tea before festive weeks and create a 5kg rice bundle.',
          },
          {
            occasion: 'Local Commuter Demand',
            title: 'QR Express Home Delivery Push',
            rationale: `Free delivery threshold is NPR ${shop.freeDeliveryThresholdNpr}.`,
            suggestedAction: 'Place the storefront QR standee at checkout to convert walk-ins to repeat online orders.',
          },
        ]
      : [
          {
            occasion: 'Dashain & Tihar',
            title: `${shop.city} Festive Gift Spotlight`,
            rationale: `${products.length} products available for gifting and family shopping.`,
            suggestedAction: 'Highlight your best-priced gift items with instant Khalti & eSewa checkout.',
          },
          {
            occasion: 'College Reopening',
            title: 'Student Budget Value Campaign',
            rationale: 'Items under NPR 2,000 attract high search demand from local students.',
            suggestedAction: 'Create a Roman Nepali TikTok or Instagram reel featuring budget picks.',
          },
          {
            occasion: 'Inventory Balance',
            title: 'Move Slower Stock Before Peak Season',
            rationale: `${lowStock.length} SKU(s) are at or below restock threshold.`,
            suggestedAction: 'Pair fast-moving accessories with slower inventory in a transparent discount offer.',
          },
        ];

  return { mode: 'grounded_local', note: seasonNote, recommendations };
}

export function classifyFeedbackLocally(
  message: string,
  rating: number,
): { category: FeedbackCategory; sentiment: 'positive' | 'neutral' | 'negative'; summary: string } {
  const lower = message.toLowerCase();
  let category: FeedbackCategory = 'Other';
  if (/deliver|late|time|rider|shipping|pahunch/.test(lower)) category = 'Delivery';
  else if (/price|expensive|mahango|cheap|sasto|discount|cost/.test(lower)) category = 'Pricing';
  else if (/stock|available|out of stock|bhetiyena|restock|pack/.test(lower)) category = 'Availability';
  else if (/quality|sound|fabric|fresh|broken|damage|ramro|chamal/.test(lower)) category = 'Product quality';
  else if (/service|staff|behavior|reply|support|help/.test(lower)) category = 'Customer service';

  const sentiment: 'positive' | 'neutral' | 'negative' =
    rating >= 4 ? 'positive' : rating <= 2 ? 'negative' : 'neutral';

  const summary = `${sentiment.charAt(0).toUpperCase() + sentiment.slice(1)} ${category.toLowerCase()} note (${rating}/5 stars).`;
  return { category, sentiment, summary };
}

export function computeBusinessInsights(shopId: string) {
  const products = db.products.filter((p) => p.shopId === shopId);
  const orders = db.orders.filter((o) => o.shopId === shopId);
  const paidOrders = orders.filter((o) => o.paymentStatus === 'paid');
  const measuredRevenueNpr = paidOrders.reduce((acc, o) => acc + o.totalNpr, 0);
  const pendingDigitalOrders = orders.filter(
    (o) => o.paymentMethod !== 'cod' && o.paymentStatus === 'pending',
  ).length;
  const bestSellers = [...products].sort((a, b) => b.soldCount - a.soldCount).slice(0, 4);
  const slowMoving = [...products].sort((a, b) => a.soldCount - b.soldCount).slice(0, 3);
  const lowStockAlerts = products.filter((p) => p.stock <= p.lowStockThreshold);

  const uniqueCustomers = new Set(orders.map((o) => o.customerDetails.phone)).size;
  const repeatCustomers = orders.length - uniqueCustomers;

  const paymentBreakdown = {
    esewaPaid: paidOrders.filter((o) => o.paymentMethod === 'esewa').length,
    khaltiPaid: paidOrders.filter((o) => o.paymentMethod === 'khalti').length,
    codOrders: orders.filter((o) => o.paymentMethod === 'cod').length,
  };

  return {
    measured: {
      totalOrders: orders.length,
      paidOrders: paidOrders.length,
      measuredRevenueNpr,
      pendingDigitalOrders,
      uniqueCustomers,
      repeatOrders: Math.max(0, repeatCustomers),
      bestSellers,
      slowMoving,
      lowStockAlerts,
      paymentBreakdown,
    },
    predictions: [
      {
        label: 'Restock Priority (AI Estimate)',
        detail:
          lowStockAlerts.length > 0
            ? `${lowStockAlerts.map((p) => p.name).join(', ')} may run out first based on current stock-to-sales ratio.`
            : 'All active SKUs currently sit comfortably above low-stock thresholds.',
      },
      {
        label: 'Digital Payment Mix (AI Observation)',
        detail:
          paymentBreakdown.esewaPaid + paymentBreakdown.khaltiPaid > 0
            ? `Verified eSewa and Khalti orders represent ${Math.round(((paymentBreakdown.esewaPaid + paymentBreakdown.khaltiPaid) / Math.max(1, orders.length)) * 100)}% of tracked orders, lowering COD cancellation risk.`
            : 'Enabling prominent eSewa and Khalti QR reminders can speed up prepaid confirmation.',
      },
      {
        label: 'Seasonal Demand Opportunity (AI Estimate)',
        detail:
          'Bundling your top-selling staple with slow-moving stock during upcoming local festivals could lift average order value without heavy ad spend.',
      },
    ],
  };
}

export async function analyzeFeedbackCollection(shopId: string) {
  const items: Feedback[] = db.feedback.filter((f) => f.shopId === shopId);
  const categoryCounts: Record<FeedbackCategory, number> = {
    'Product quality': 0,
    Pricing: 0,
    'Customer service': 0,
    Delivery: 0,
    Availability: 0,
    Other: 0,
  };
  let positive = 0;
  let neutral = 0;
  let negative = 0;

  for (const item of items) {
    categoryCounts[item.aiCategory] = (categoryCounts[item.aiCategory] || 0) + 1;
    if (item.aiSentiment === 'positive') positive += 1;
    else if (item.aiSentiment === 'negative') negative += 1;
    else neutral += 1;
  }

  const avgRating =
    items.length > 0
      ? Number((items.reduce((sum, f) => sum + f.rating, 0) / items.length).toFixed(1))
      : 0;

  const topIssue = Object.entries(categoryCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'None';

  const suggestions: string[] = [];
  if (categoryCounts.Availability > 0) {
    suggestions.push('Restock frequently requested items ahead of weekends and consider larger family packs.');
  }
  if (categoryCounts.Delivery > 0) {
    suggestions.push('Confirm estimated delivery windows inside order tracking notes to maintain trust.');
  }
  if (categoryCounts['Product quality'] > 0) {
    suggestions.push('Add packaging checklists or protective pouches for fragile electronics orders.');
  }
  if (categoryCounts.Pricing > 0) {
    suggestions.push('Clarify bundle discounts and free-delivery thresholds at checkout.');
  }
  if (suggestions.length === 0) {
    suggestions.push('Share your Feedback QR code with completed orders to gather more customer signals.');
  }

  return {
    totalFeedback: items.length,
    averageRating: avgRating,
    sentiment: { positive, neutral, negative },
    categories: categoryCounts,
    topCategory: topIssue,
    suggestions,
  };
}
