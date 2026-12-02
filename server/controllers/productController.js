const Product = require('../models/product');
const { getIO } = require('../config/socket');

/** Recalculates stock status from quantity vs reorder level. */
const updateProductStatus = (product) => {
  if (product.stockQuantity === 0) {
    product.status = 'Out of Stock';
  } else if (product.stockQuantity <= product.reorderLevel) {
    product.status = 'Low Stock';
  } else {
    product.status = 'In Stock';
  }
  return product;
};

const emitStockAlert = (userId, product, alertType) => {
  try {
    const io = getIO();
    io.to(`user_${userId}`).emit('stock_alert', {
      alertType,
      product: {
        id: product._id,
        name: product.name,
        sku: product.sku,
        stockQuantity: product.stockQuantity,
        reorderLevel: product.reorderLevel,
        status: product.status,
      },
      timestamp: new Date(),
    });
  } catch (error) {
    console.error('Socket.IO emit error:', error.message);
  }
};

const notFound = (res) => res.status(404).json({ error: 'Product not found' });

// Create a new product
exports.createProduct = async (req, res) => {
  try {
    const { name, price, category, supplierName } = req.body;
    if (!name || price === undefined || !category || !supplierName) {
      return res.status(400).json({ error: 'Name, price, category, and supplier name are required' });
    }

    const sku = req.body.sku ? String(req.body.sku).trim() : `SKU-${Date.now()}`;

    let product = new Product({
      ...req.body,
      businessId: req.businessId,
      userId: req.user._id,
      sku,
      price: Number(price),
      image: req.body.image || 'https://images.unsplash.com/photo-1560472354-b33ff0c44a43?w=400&h=300&fit=crop',
      featured: req.body.featured || false,
    });

    product = updateProductStatus(product);
    await product.save();

    if (product.status === 'Low Stock') emitStockAlert(req.user._id, product, 'low_stock');
    else if (product.status === 'Out of Stock') emitStockAlert(req.user._id, product, 'out_of_stock');

    res.status(201).json(product);
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ error: 'A product with this SKU already exists in your business' });
    }
    res.status(error.name === 'ValidationError' ? 400 : 500).json({ error: error.message });
  }
};

exports.getAllProducts = async (req, res) => {
  try {
    const filter = { businessId: req.businessId };
    if (req.query.category) filter.category = req.query.category;
    if (req.query.search) {
      const safe = String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [{ name: new RegExp(safe, 'i') }, { sku: new RegExp(safe, 'i') }];
    }

    const products = await Product.find(filter).sort({ createdAt: -1 });
    res.json(products);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

exports.getProductById = async (req, res) => {
  try {
    const product = await Product.findOne({ _id: req.params.id, businessId: req.businessId });
    if (!product) return notFound(res);
    res.json(product);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

exports.updateProduct = async (req, res) => {
  try {
    const { name, price, category, supplierName } = req.body;
    if (!name || price === undefined || !category || !supplierName) {
      return res.status(400).json({ error: 'Name, price, category, and supplier name are required' });
    }

    const oldProduct = await Product.findOne({ _id: req.params.id, businessId: req.businessId });
    if (!oldProduct) return notFound(res);

    const oldStock = oldProduct.stockQuantity;
    const newStock = req.body.stockQuantity !== undefined ? req.body.stockQuantity : oldStock;

    // Tenant and owner are never client-assignable.
    const { businessId, userId, ...updates } = req.body;

    let product = await Product.findOneAndUpdate(
      { _id: req.params.id, businessId: req.businessId },
      { ...updates, price: Number(price) },
      { new: true, runValidators: true }
    );

    product = updateProductStatus(product);
    await product.save();

    if (oldStock > 0 && newStock === 0) emitStockAlert(req.user._id, product, 'out_of_stock');
    else if (oldStock > product.reorderLevel && newStock <= product.reorderLevel && newStock > 0)
      emitStockAlert(req.user._id, product, 'low_stock');
    else if (oldStock <= product.reorderLevel && newStock > product.reorderLevel)
      emitStockAlert(req.user._id, product, 'restocked');

    res.json(product);
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ error: 'A product with this SKU already exists in your business' });
    }
    res.status(error.name === 'ValidationError' ? 400 : 500).json({ error: error.message });
  }
};

exports.deleteProduct = async (req, res) => {
  try {
    const product = await Product.findOneAndDelete({
      _id: req.params.id,
      businessId: req.businessId,
    });
    if (!product) return notFound(res);
    res.json({ message: 'Product deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};
