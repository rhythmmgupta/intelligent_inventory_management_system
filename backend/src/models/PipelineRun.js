const mongoose = require('mongoose');

const pipelineStepSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    label: { type: String, required: true },
    status: {
      type: String,
      enum: ['pending', 'processing', 'completed', 'warning', 'failed'],
      required: true,
    },
    detail: { type: String, required: true },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const pipelineRunSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
      index: true,
    },
    sku: { type: String, required: true },
    productName: { type: String, required: true },
    category: { type: String, required: true },
    seasonalTag: { type: String, default: 'None' },
    triggerType: {
      type: String,
      enum: ['PRODUCT_ADDED', 'PRODUCT_UPDATED', 'CART_CHECKOUT', 'MANUAL_RUN'],
      required: true,
    },
    overallStatus: {
      type: String,
      enum: ['completed', 'warning', 'failed'],
      required: true,
    },
    steps: { type: [pipelineStepSchema], default: [] },
    snapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
    triggeredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

pipelineRunSchema.index({ createdAt: -1 });

module.exports = mongoose.model('PipelineRun', pipelineRunSchema);
