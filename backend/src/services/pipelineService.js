const Product = require('../models/Product');
const InventoryBatch = require('../models/InventoryBatch');
const WasteLog = require('../models/WasteLog');
const ReorderRecommendation = require('../models/ReorderRecommendation');
const PipelineRun = require('../models/PipelineRun');
const { aggregateProductStock } = require('./stockService');
const { getStoreConfig } = require('./inventoryQueryService');
const { predictForProducts } = require('./mlClientService');
const { recordAudit } = require('./auditService');

/**
 * Generates unified, plain-English recommendations combining expiry status,
 * active stock vs threshold, ML demand forecast, and seasonal/festival context.
 */
function buildUnifiedRecommendations(item, prediction) {
  const recommendations = [];

  if (item.expiredQuantity > 0) {
    recommendations.push({
      type: 'EXPIRED_STOCK',
      severity: 'critical',
      message: `Product has ${item.expiredQuantity} expired ${item.unit}—remove from available stock and log disposal.`,
    });
  }

  if (item.nearExpiryQuantity > 0) {
    const daysText =
      item.earliestDaysRemaining !== null
        ? `${item.earliestDaysRemaining} day(s)`
        : 'soon';
    recommendations.push({
      type: 'NEAR_EXPIRY',
      severity: 'warning',
      message: `Product is near expiry (${daysText} left)—prioritize selling or apply discount.`,
    });
  }

  const needsRestock =
    item.availabilityStatus !== 'in_stock' ||
    (prediction && prediction.recommendedReorderQuantity > 0);

  if (needsRestock) {
    const qty =
      prediction && prediction.recommendedReorderQuantity > 0
        ? prediction.recommendedReorderQuantity
        : item.reorderQuantity;
    recommendations.push({
      type: 'RESTOCK',
      severity: item.availabilityStatus === 'out_of_stock' ? 'critical' : 'warning',
      message: `Restock required: active usable stock (${item.activeUsableQuantity} ${item.unit}) vs threshold (${item.minStockThreshold}). Order +${qty} ${item.unit}.`,
    });
  } else {
    recommendations.push({
      type: 'STOCK_OK',
      severity: 'ok',
      message: 'Stock is sufficient for near-term demand.',
    });
  }

  if (item.seasonalTag && item.seasonalTag !== 'None') {
    const isFestival = ['Diwali', 'Holi', 'Festive'].includes(item.seasonalTag);
    recommendations.push({
      type: 'SEASONAL',
      severity: isFestival ? 'info' : 'ok',
      message: isFestival
        ? `Demand expected to increase during ${item.seasonalTag}—increase purchase quantity before the festival.`
        : `Seasonal tag (${item.seasonalTag}) active in demand forecast.`,
    });
  }

  if (item.wastedQuantity > item.activeUsableQuantity && item.wastedQuantity > 0) {
    recommendations.push({
      type: 'WASTE_CONTROL',
      severity: 'warning',
      message: 'High historical wastage detected—reduce future purchase quantity per lot.',
    });
  }

  return recommendations;
}

/**
 * Executes and persists the visible 7-step automated inventory pipeline for a product:
 * Product Added -> Inventory Record Created -> Expiry Validation -> Stock-Level Validation
 * -> ML Demand Prediction -> Inventory Status Updated -> Recommendation Generated.
 */
async function executeInventoryPipeline({
  productId,
  triggerType = 'MANUAL_RUN',
  eventDetail = '',
  req = null,
}) {
  const steps = [];
  const now = () => new Date();

  const product = await Product.findById(productId).lean();
  if (!product || !product.isActive) {
    throw new Error('Target product not found for pipeline execution.');
  }

  // Step 1: Trigger Event
  steps.push({
    key: 'product_event',
    label: triggerType === 'CART_CHECKOUT' ? 'Cart / Sale Processed' : 'Product Added',
    status: 'completed',
    detail: eventDetail || `${product.name} (${product.sku}) entered automated inventory pipeline.`,
    timestamp: now(),
  });

  // Step 2: Inventory Record Created / Loaded
  const [storeConfig, batches, wasteAgg] = await Promise.all([
    getStoreConfig(),
    InventoryBatch.find({ productId: product._id }).lean(),
    WasteLog.aggregate([
      { $match: { productId: product._id } },
      {
        $group: {
          _id: null,
          wastedQuantity: { $sum: '$quantityWasted' },
          wastedLossAmount: { $sum: '$estimatedLossAmount' },
        },
      },
    ]),
  ]);

  steps.push({
    key: 'record_created',
    label: 'Inventory Record Created',
    status: 'completed',
    detail: `Persisted in MongoDB (${batches.length} batch record(s) tracked for ${product.sku}).`,
    timestamp: now(),
  });

  const waste = wasteAgg[0] || { wastedQuantity: 0, wastedLossAmount: 0 };
  const item = aggregateProductStock({
    product,
    batches,
    wastedQuantity: waste.wastedQuantity,
    wastedLossAmount: waste.wastedLossAmount,
    nearExpiryWindowDays: storeConfig.defaultNearExpiryDays || product.nearExpiryWindowDays || 7,
  });

  // Step 3: Expiry Validation
  let expiryStepStatus = 'completed';
  let expiryDetail = `Active/Valid: ${item.activeUsableQuantity} ${item.unit} usable`;
  if (item.earliestDaysRemaining !== null) {
    expiryDetail += ` (${item.earliestDaysRemaining} day(s) until earliest expiry).`;
  }
  if (item.expiredQuantity > 0 && item.activeUsableQuantity === 0) {
    expiryStepStatus = 'failed';
    expiryDetail = `Expired: ${item.expiredQuantity} ${item.unit} past expiry date — excluded from available stock.`;
  } else if (item.expiredQuantity > 0 || item.nearExpiryQuantity > 0) {
    expiryStepStatus = 'warning';
    const parts = [];
    if (item.nearExpiryQuantity > 0) {
      parts.push(`${item.nearExpiryQuantity} ${item.unit} Near Expiry (${item.earliestDaysRemaining}d left)`);
    }
    if (item.expiredQuantity > 0) {
      parts.push(`${item.expiredQuantity} ${item.unit} Expired (excluded from usable stock)`);
    }
    expiryDetail = parts.join(' · ');
  }

  steps.push({
    key: 'expiry_validation',
    label: 'Expiry Validation',
    status: expiryStepStatus,
    detail: expiryDetail,
    timestamp: now(),
  });

  // Step 4: Stock-Level Validation
  let stockStepStatus = 'completed';
  let stockDetail = `In Stock: ${item.activeUsableQuantity} ${item.unit} usable (threshold: ${item.minStockThreshold}).`;
  if (item.availabilityStatus === 'out_of_stock') {
    stockStepStatus = 'failed';
    stockDetail = `Out of Stock: 0 ${item.unit} active usable stock (threshold: ${item.minStockThreshold}).`;
  } else if (item.availabilityStatus === 'low_stock') {
    stockStepStatus = 'warning';
    stockDetail = `Low Stock: ${item.activeUsableQuantity} ${item.unit} usable <= threshold (${item.minStockThreshold}).`;
  }

  steps.push({
    key: 'stock_validation',
    label: 'Stock-Level Validation',
    status: stockStepStatus,
    detail: stockDetail,
    timestamp: now(),
  });

  // Step 5: ML Demand Prediction (uses existing FastAPI RandomForest / fallback)
  let prediction = null;
  let mlStepStatus = 'completed';
  let mlDetail = '';

  try {
    const preds = await predictForProducts([item], storeConfig);
    prediction = preds[item.id];
    if (!prediction) {
      throw new Error('Prediction payload empty');
    }
    if (prediction.predictionSource === 'rule_fallback') {
      mlStepStatus = 'warning';
      mlDetail = `${prediction.modelUsed} (Fallback): ${prediction.predictedDailyDemand}/day (${prediction.predicted7DayDemand} next 7d). ${prediction.explanation}`;
    } else {
      mlStepStatus = 'completed';
      mlDetail = `${prediction.modelUsed}: ${prediction.predictedDailyDemand}/day (${prediction.predicted7DayDemand} next 7d), confidence ${Math.round((prediction.confidenceScore || 0.85) * 100)}%.`;
    }
  } catch (err) {
    mlStepStatus = 'failed';
    mlDetail = `ML prediction failed (${err.message}).`;
  }

  steps.push({
    key: 'ml_prediction',
    label: 'ML Demand Prediction',
    status: mlStepStatus,
    detail: mlDetail,
    timestamp: now(),
  });

  // Step 6: Inventory Status Updated (sync reorder recommendation in DB)
  const needsReorder =
    item.availabilityStatus !== 'in_stock' ||
    (prediction && prediction.recommendedReorderQuantity > 0);

  if (needsReorder) {
    const recQty =
      prediction && prediction.recommendedReorderQuantity > 0
        ? prediction.recommendedReorderQuantity
        : item.reorderQuantity;
    const urgency =
      item.availabilityStatus === 'out_of_stock' || (prediction && prediction.stockoutRisk === 'HIGH')
        ? 'critical'
        : item.availabilityStatus === 'low_stock'
        ? 'high'
        : 'normal';

    await ReorderRecommendation.findOneAndUpdate(
      { productId: product._id, status: { $in: ['pending', 'approved'] } },
      {
        productId: product._id,
        activeStockAtGeneration: item.activeUsableQuantity,
        predictedDailyDemand: prediction ? prediction.predictedDailyDemand : 0,
        recommendedReorderPoint: prediction ? prediction.recommendedReorderPoint : item.minStockThreshold,
        recommendedQuantity: recQty,
        predictedStockoutDays: prediction ? prediction.predictedStockoutDays : null,
        predictionSource: prediction ? prediction.predictionSource : 'rule_fallback',
        explanation: prediction ? prediction.explanation : 'Threshold-based reorder.',
        urgency,
      },
      { upsert: true, new: true }
    );
  }

  steps.push({
    key: 'status_updated',
    label: 'Inventory Status Updated',
    status: 'completed',
    detail: `Status: ${item.statusLabels.join(', ')}${needsReorder ? ' · Reorder queue updated' : ''}.`,
    timestamp: now(),
  });

  // Step 7: Recommendations Generated
  const recommendations = buildUnifiedRecommendations(item, prediction);
  const hasCriticalOrWarn = recommendations.some(
    (r) => r.severity === 'critical' || r.severity === 'warning'
  );

  steps.push({
    key: 'recommendation_generated',
    label: 'Recommendation Generated',
    status: hasCriticalOrWarn ? 'warning' : 'completed',
    detail: recommendations.map((r) => r.message).join(' '),
    timestamp: now(),
  });

  let overallStatus = 'completed';
  if (steps.some((s) => s.status === 'failed')) {
    overallStatus = 'failed';
  } else if (steps.some((s) => s.status === 'warning')) {
    overallStatus = 'warning';
  }

  const pipelineRun = await PipelineRun.create({
    productId: product._id,
    sku: product.sku,
    productName: product.name,
    category: product.category,
    seasonalTag: product.seasonalTag || 'None',
    triggerType,
    overallStatus,
    steps,
    snapshot: {
      activeUsableQuantity: item.activeUsableQuantity,
      expiredQuantity: item.expiredQuantity,
      nearExpiryQuantity: item.nearExpiryQuantity,
      totalPhysicalQuantity: item.totalPhysicalQuantity,
      minStockThreshold: item.minStockThreshold,
      unit: item.unit,
      availabilityStatus: item.availabilityStatus,
      expiryStatus: item.expiryStatus,
      statusLabels: item.statusLabels,
      earliestDaysRemaining: item.earliestDaysRemaining,
      prediction,
      recommendations,
    },
    triggeredBy: req && req.user ? req.user.id : null,
  });

  await recordAudit({
    req,
    action: 'PIPELINE_EXECUTED',
    targetCollection: 'pipeline_runs',
    targetId: pipelineRun._id.toString(),
    summary: `Executed 7-step inventory pipeline for ${product.name} (${overallStatus})`,
    metadata: { triggerType, overallStatus, productId: product._id.toString() },
  });

  return { item, pipelineRun };
}

module.exports = {
  executeInventoryPipeline,
  buildUnifiedRecommendations,
};
