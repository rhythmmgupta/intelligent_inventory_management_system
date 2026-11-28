const request = require('supertest');
const bcrypt = require('bcryptjs');
const createApp = require('../src/app');
const User = require('../src/models/User');
const { getStoreToday, addDaysUTC, formatISODate } = require('../src/utils/dateUtils');

const app = createApp();

async function loginManager() {
  const password = 'TestPassword123!';
  const passwordHash = await bcrypt.hash(password, 8);
  await User.create({
    name: 'Pipeline Manager',
    email: 'pipeline-mgr@test.local',
    passwordHash,
    role: 'manager',
  });
  const res = await request(app)
    .post('/api/auth/login')
    .send({ email: 'pipeline-mgr@test.local', password });
  return res.body.token;
}

describe('Automated 7-Step Inventory Pipeline & Product Lifecycle', () => {
  test('runs 7-step pipeline on add, update, cart checkout, and supports product deletion', async () => {
    const token = await loginManager();
    const today = getStoreToday();

    // 1. Add Diwali sweet product with historical monthly avg -> triggers pipeline
    const addRes = await request(app)
      .post('/api/inventory/batches')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku: 'SWT-901',
        name: 'Kaju Katli 500g',
        category: 'Sweets',
        unit: 'boxes',
        minStockThreshold: 15,
        reorderQuantity: 40,
        seasonalTag: 'Diwali',
        historicalMonthlyAvg: 450,
        batchNumber: 'KK-001',
        quantity: 30,
        purchaseDate: formatISODate(addDaysUTC(today, -1)),
        expiryDate: formatISODate(addDaysUTC(today, 12)),
        supplier: 'Bikanerwala',
        costPrice: 340,
        sellingPrice: 520,
        storeLocation: 'Mithai Counter',
      });

    expect(addRes.status).toBe(201);
    expect(addRes.body.pipelineRun).toBeDefined();
    expect(addRes.body.pipelineRun.steps).toHaveLength(7);
    expect(addRes.body.pipelineRun.steps.map((s) => s.label)).toEqual([
      'Product Added',
      'Inventory Record Created',
      'Expiry Validation',
      'Stock-Level Validation',
      'ML Demand Prediction',
      'Inventory Status Updated',
      'Recommendation Generated',
    ]);
    // Cold-start historical fallback with Diwali uplift recommends increasing stock
    const recMessages = addRes.body.pipelineRun.snapshot.recommendations.map((r) => r.message).join(' ');
    expect(recMessages).toMatch(/Diwali/i);

    const productId = addRes.body.product._id;

    // 2. Update product metadata -> re-runs pipeline
    const updRes = await request(app)
      .patch(`/api/inventory/products/${productId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ minStockThreshold: 50 });

    expect(updRes.status).toBe(200);
    expect(updRes.body.pipelineRun.triggerType).toBe('PRODUCT_UPDATED');
    expect(updRes.body.pipelineRun.overallStatus).toBe('warning');

    // 3. Cart checkout -> deducts FEFO & runs pipeline
    const cartRes = await request(app)
      .post('/api/sales/checkout')
      .set('Authorization', `Bearer ${token}`)
      .send({ items: [{ productId, quantitySold: 5 }] });

    expect(cartRes.status).toBe(201);
    expect(cartRes.body.sales).toHaveLength(1);
    expect(cartRes.body.pipelineRuns[0].triggerType).toBe('CART_CHECKOUT');
    expect(cartRes.body.pipelineRuns[0].snapshot.activeUsableQuantity).toBe(25);

    // 4. Delete product with sales history -> safely archives while preserving audit history
    const delArchived = await request(app)
      .delete(`/api/inventory/products/${productId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(delArchived.status).toBe(200);
    expect(delArchived.body.archived).toBe(true);

    // 5. Add and hard-delete unused product
    const unusedRes = await request(app)
      .post('/api/inventory/batches')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku: 'TMP-001',
        name: 'Temp Sweet',
        category: 'Sweets',
        unit: 'boxes',
        minStockThreshold: 5,
        reorderQuantity: 10,
        batchNumber: 'TMP-B1',
        quantity: 10,
        purchaseDate: formatISODate(today),
        expiryDate: formatISODate(addDaysUTC(today, 5)),
        supplier: 'Local',
        costPrice: 100,
        sellingPrice: 150,
        storeLocation: 'Shelf 2',
      });
    expect(unusedRes.status).toBe(201);

    const delHard = await request(app)
      .delete(`/api/inventory/products/${unusedRes.body.product._id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(delHard.status).toBe(200);
    expect(delHard.body.archived).toBe(false);
  });

  test('marks pipeline failed when only expired stock exists (excluded from active stock)', async () => {
    const token = await loginManager();
    const today = getStoreToday();

    const expRes = await request(app)
      .post('/api/inventory/batches')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku: 'EXP-99',
        name: 'Expired Milk Cake',
        category: 'Sweets',
        unit: 'boxes',
        minStockThreshold: 10,
        reorderQuantity: 20,
        batchNumber: 'MC-EXP',
        quantity: 15,
        purchaseDate: formatISODate(addDaysUTC(today, -10)),
        expiryDate: formatISODate(addDaysUTC(today, -2)),
        supplier: 'SweetCo',
        costPrice: 200,
        sellingPrice: 300,
        storeLocation: 'Counter 3',
      });

    expect(expRes.status).toBe(201);
    const run = expRes.body.pipelineRun;
    expect(run.overallStatus).toBe('failed');
    expect(run.snapshot.activeUsableQuantity).toBe(0);
    expect(run.snapshot.expiredQuantity).toBe(15);

    const expiryStep = run.steps.find((s) => s.key === 'expiry_validation');
    const stockStep = run.steps.find((s) => s.key === 'stock_validation');
    expect(expiryStep.status).toBe('failed');
    expect(stockStep.status).toBe('failed');
  });
});
