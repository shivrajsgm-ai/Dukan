export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'DukaanMitra AI REST API',
    version: '1.0.0',
    description:
      'REST API for DukaanMitra AI — Nepal local business growth platform with verified eSewa ePay v2 and Khalti ePayment v2 integrations, RBAC, QR storefronts, and server-side Gemini AI.',
  },
  servers: [{ url: '/api', description: 'Same-origin API server' }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'HMAC-signed session token',
      },
    },
  },
  paths: {
    '/auth/register': { post: { summary: 'Register customer or shopkeeper account', tags: ['Auth'] } },
    '/auth/login': { post: { summary: 'Authenticate and receive Bearer session token', tags: ['Auth'] } },
    '/auth/logout': { post: { summary: 'Sign out current session', tags: ['Auth'] } },
    '/auth/me': { get: { summary: 'Get authenticated profile and preferences', tags: ['Auth'], security: [{ bearerAuth: [] }] } },
    '/shops': {
      get: { summary: 'List active shops with optional city/category/QR token filtering', tags: ['Shops'] },
      post: { summary: 'Register a new shop (shopkeeper/admin)', tags: ['Shops'], security: [{ bearerAuth: [] }] },
    },
    '/shops/{id}': {
      get: { summary: 'Get shop details by ID or non-guessable QR token', tags: ['Shops'] },
      put: { summary: 'Update shop settings (owner/admin)', tags: ['Shops'], security: [{ bearerAuth: [] }] },
    },
    '/shops/{id}/qr': { get: { summary: 'Generate storefront and feedback QR code data URLs', tags: ['Shops'] } },
    '/products': {
      get: { summary: 'List/search/filter products with pagination', tags: ['Products'] },
      post: { summary: 'Create product (shopkeeper/admin)', tags: ['Products'], security: [{ bearerAuth: [] }] },
    },
    '/products/{id}': {
      put: { summary: 'Update product & inventory (owner/admin)', tags: ['Products'], security: [{ bearerAuth: [] }] },
      delete: { summary: 'Delete product (owner/admin)', tags: ['Products'], security: [{ bearerAuth: [] }] },
    },
    '/orders': {
      post: { summary: 'Create an order with server-authoritative totals', tags: ['Orders'], security: [{ bearerAuth: [] }] },
      get: { summary: 'List orders scoped to authenticated role', tags: ['Orders'], security: [{ bearerAuth: [] }] },
    },
    '/orders/track/{trackingId}': { get: { summary: 'Track order status by unique tracking ID', tags: ['Orders'] } },
    '/orders/{id}/status': { patch: { summary: 'Advance order fulfillment status (shopkeeper/admin)', tags: ['Orders'], security: [{ bearerAuth: [] }] } },
    '/payments/config': { get: { summary: 'Public gateway availability and live/sandbox mode descriptor', tags: ['Payments'] } },
    '/payments/esewa/initiate': { post: { summary: 'Initiate eSewa ePay v2 payment with HMAC-SHA256 signature', tags: ['Payments'], security: [{ bearerAuth: [] }] } },
    '/payments/esewa/verify': { post: { summary: 'Verify eSewa Base64 callback HMAC signature and server-side status', tags: ['Payments'], security: [{ bearerAuth: [] }] } },
    '/payments/khalti/initiate': { post: { summary: 'Initiate Khalti ePayment v2 session (amount in paisa)', tags: ['Payments'], security: [{ bearerAuth: [] }] } },
    '/payments/khalti/verify': { post: { summary: 'Verify Khalti pidx via server-to-server lookup API', tags: ['Payments'], security: [{ bearerAuth: [] }] } },
    '/payments/{orderId}/retry': { post: { summary: 'Safely cancel stale pending attempts and re-initiate payment', tags: ['Payments'], security: [{ bearerAuth: [] }] } },
    '/payments/{orderId}/receipt': { get: { summary: 'Retrieve verified payment receipt summary', tags: ['Payments'], security: [{ bearerAuth: [] }] } },
    '/payments/sandbox/complete': { post: { summary: 'Simulate signed callback outcomes in sandbox mode only', tags: ['Payments'], security: [{ bearerAuth: [] }] } },
    '/ai/chat': { post: { summary: 'Multilingual AI shopping assistant grounded in live inventory', tags: ['AI'] } },
    '/ai/recommendations': { post: { summary: 'Nepal cultural & seasonal campaign recommendations', tags: ['AI'], security: [{ bearerAuth: [] }] } },
    '/ai/marketing': { post: { summary: 'Generate social/festival marketing copy', tags: ['AI'], security: [{ bearerAuth: [] }] } },
    '/ai/business-insights': { post: { summary: 'Measured KPIs vs AI predictions for a shop', tags: ['AI'], security: [{ bearerAuth: [] }] } },
    '/ai/feedback-analysis': { post: { summary: 'Categorize customer feedback and suggest improvements', tags: ['AI'], security: [{ bearerAuth: [] }] } },
    '/campaigns': {
      get: { summary: 'List shop campaigns', tags: ['Marketing'], security: [{ bearerAuth: [] }] },
      post: { summary: 'Save generated campaign', tags: ['Marketing'], security: [{ bearerAuth: [] }] },
    },
    '/feedback': {
      post: { summary: 'Submit customer feedback or complaint', tags: ['Feedback'] },
      get: { summary: 'List feedback entries', tags: ['Feedback'] },
    },
    '/feedback/analytics': { get: { summary: 'Aggregated feedback sentiment and category analytics', tags: ['Feedback'] } },
    '/admin/dashboard': { get: { summary: 'Super Admin platform analytics & payment summary', tags: ['Admin'], security: [{ bearerAuth: [] }] } },
    '/admin/users': { get: { summary: 'Super Admin user directory', tags: ['Admin'], security: [{ bearerAuth: [] }] } },
    '/admin/shops': { get: { summary: 'Super Admin shop directory', tags: ['Admin'], security: [{ bearerAuth: [] }] } },
    '/admin/shops/{id}/status': { patch: { summary: 'Activate or suspend a shop account', tags: ['Admin'], security: [{ bearerAuth: [] }] } },
    '/admin/security-logs': { get: { summary: 'Audit logs for payments, auth failures, and tampered callbacks', tags: ['Admin'], security: [{ bearerAuth: [] }] } },
  },
};
