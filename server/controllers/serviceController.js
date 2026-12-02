const mongoose = require('mongoose');
const Service = require('../models/service');
const TeamMember = require('../models/team');
const Location = require('../models/location');
const User = require('../models/user');
const { getIO } = require('../config/socket');

const tenantError = (message) => Object.assign(new Error(message), { status: 400 });

/**
 * Accepts only team member / location ids owned by this business.
 * Without this, a service could store (and later populate) another tenant's
 * documents just by guessing their ids.
 */
const scopeServiceReferences = async (businessId, payload) => {
  const scoped = {};

  if (payload.availableTeamMembers !== undefined) {
    const ids = [...new Set((payload.availableTeamMembers || []).map(String))];
    if (ids.some((id) => !mongoose.isValidObjectId(id))) {
      throw tenantError('Invalid team member id');
    }
    if (ids.length > 0) {
      const owned = await TeamMember.countDocuments({ _id: { $in: ids }, businessId });
      if (owned !== ids.length) {
        throw tenantError('One or more team members do not belong to this business');
      }
    }
    scoped.availableTeamMembers = ids;
  }

  if (payload.locations !== undefined) {
    const ids = [...new Set((payload.locations || []).map(String))];
    if (ids.some((id) => !mongoose.isValidObjectId(id))) {
      throw tenantError('Invalid location id');
    }
    if (ids.length > 0) {
      const owned = await Location.countDocuments({ _id: { $in: ids }, businessId });
      if (owned !== ids.length) {
        throw tenantError('One or more locations do not belong to this business');
      }
    }
    scoped.locations = ids;
  }

  return scoped;
};

/** Publishes a change to the storefront of the business owner (by invite code). */
const emitStorefrontSync = async (user, type, service) => {
  try {
    const io = getIO();
    const owner = await User.findById(user._id).select('inviteCode');
    if (owner?.inviteCode) {
      io.to(`storefront_${owner.inviteCode}`).emit('service_sync', { type, service });
    }
  } catch (error) {
    console.error('Storefront sync emit error:', error.message);
  }
};

// @desc    Create a new service
// @route   POST /api/services
// @access  Private (Admin/Business Owner)
exports.createService = async (req, res) => {
  try {
    const { name, description, price, duration, category, isActive, maxBookingsPerSlot, image } = req.body;

    if (!name || price === undefined || !duration) {
      return res.status(400).json({ message: 'Name, price, and duration are required' });
    }

    const references = await scopeServiceReferences(req.businessId, req.body);

    const service = new Service({
      businessId: req.businessId,
      userId: req.user._id,
      name,
      description,
      price: Number(price),
      duration,
      category,
      isActive: isActive !== undefined ? isActive : true,
      maxBookingsPerSlot: maxBookingsPerSlot || 1,
      availableTeamMembers: references.availableTeamMembers || [],
      locations: references.locations || [],
      image,
    });

    await service.save();
    await emitStorefrontSync(req.user, 'insert', service);

    res.status(201).json({ message: 'Service created successfully', service });
  } catch (error) {
    console.error('Create service error:', error.message);
    res.status(error.status || (error.name === 'ValidationError' ? 400 : 500)).json({
      message: error.status === 400 ? error.message : 'Failed to create service',
      error: error.message,
    });
  }
};

// @desc    Get all services for the authenticated business
// @route   GET /api/services
// @access  Private
exports.getServices = async (req, res) => {
  try {
    const { category, isActive, page = 1, limit = 50 } = req.query;

    const filter = { businessId: req.businessId };
    if (category) filter.category = category;
    if (isActive !== undefined) filter.isActive = isActive === 'true';

    const services = await Service.find(filter)
      .populate('availableTeamMembers', 'fullName role')
      .populate('locations', 'name city address')
      .sort({ createdAt: -1 })
      .limit(limit * 1)
      .skip((page - 1) * limit);

    const total = await Service.countDocuments(filter);

    res.status(200).json({
      services,
      totalPages: Math.ceil(total / limit),
      currentPage: parseInt(page),
      total,
    });
  } catch (error) {
    console.error('Get services error:', error.message);
    res.status(500).json({ message: 'Failed to fetch services', error: error.message });
  }
};

// @desc    Get single service by ID
// @route   GET /api/services/:id
// @access  Private
exports.getServiceById = async (req, res) => {
  try {
    const service = await Service.findOne({
      _id: req.params.id,
      businessId: req.businessId,
    })
      .populate('availableTeamMembers', 'fullName role contactEmail phoneNumber')
      .populate('locations', 'name city address phone operatingHours');

    if (!service) {
      return res.status(404).json({ message: 'Service not found' });
    }

    res.status(200).json({ service });
  } catch (error) {
    console.error('Get service error:', error.message);
    res.status(error.name === 'CastError' ? 404 : 500).json({
      message: 'Failed to fetch service',
      error: error.message,
    });
  }
};

// @desc    Update service
// @route   PUT /api/services/:id
// @access  Private (Admin/Business Owner)
exports.updateService = async (req, res) => {
  try {
    const service = await Service.findOne({
      _id: req.params.id,
      businessId: req.businessId,
    });

    if (!service) {
      return res.status(404).json({ message: 'Service not found' });
    }

    const references = await scopeServiceReferences(req.businessId, req.body);

    const allowedUpdates = [
      'name', 'description', 'price', 'duration', 'category',
      'isActive', 'maxBookingsPerSlot', 'availableTeamMembers',
      'locations', 'image',
    ];

    allowedUpdates.forEach((field) => {
      const value = references[field] !== undefined ? references[field] : req.body[field];
      if (value !== undefined) service[field] = value;
    });

    await service.save();
    await emitStorefrontSync(req.user, 'update', service);

    res.status(200).json({ message: 'Service updated successfully', service });
  } catch (error) {
    console.error('Update service error:', error.message);
    res.status(error.status || (error.name === 'ValidationError' ? 400 : 500)).json({
      message: error.status === 400 ? error.message : 'Failed to update service',
      error: error.message,
    });
  }
};

// @desc    Delete service
// @route   DELETE /api/services/:id
// @access  Private (Admin/Business Owner)
exports.deleteService = async (req, res) => {
  try {
    const service = await Service.findOne({
      _id: req.params.id,
      businessId: req.businessId,
    });

    if (!service) {
      return res.status(404).json({ message: 'Service not found' });
    }

    await service.deleteOne();
    await emitStorefrontSync(req.user, 'delete', { _id: service._id, name: service.name });

    res.status(200).json({ message: 'Service deleted successfully' });
  } catch (error) {
    console.error('Delete service error:', error.message);
    res.status(500).json({ message: 'Failed to delete service', error: error.message });
  }
};

// @desc    Toggle service active status
// @route   PATCH /api/services/:id/toggle
// @access  Private (Admin/Business Owner)
exports.toggleServiceStatus = async (req, res) => {
  try {
    const service = await Service.findOne({
      _id: req.params.id,
      businessId: req.businessId,
    });

    if (!service) {
      return res.status(404).json({ message: 'Service not found' });
    }

    service.isActive = !service.isActive;
    await service.save();
    await emitStorefrontSync(req.user, 'update', service);

    res.status(200).json({
      message: `Service ${service.isActive ? 'activated' : 'deactivated'} successfully`,
      service,
    });
  } catch (error) {
    console.error('Toggle service status error:', error.message);
    res.status(500).json({ message: 'Failed to toggle service status', error: error.message });
  }
};

// @desc    Get service categories
// @route   GET /api/services/categories
// @access  Private
exports.getServiceCategories = async (req, res) => {
  try {
    const categories = await Service.distinct('category', {
      businessId: req.businessId,
      isActive: true,
    });

    res.status(200).json({ categories: categories.filter(Boolean) });
  } catch (error) {
    console.error('Get categories error:', error.message);
    res.status(500).json({ message: 'Failed to fetch categories', error: error.message });
  }
};

// @desc    Bulk create services (for seeding/migration)
// @route   POST /api/services/bulk
// @access  Private (Admin only)
exports.bulkCreateServices = async (req, res) => {
  try {
    const { services } = req.body;

    if (!Array.isArray(services) || services.length === 0) {
      return res.status(400).json({ message: 'Services array is required' });
    }

    const prepared = [];
    for (const service of services) {
      const references = await scopeServiceReferences(req.businessId, service);
      prepared.push({
        ...service,
        ...references,
        _id: undefined,
        businessId: req.businessId,
        userId: req.user._id,
      });
    }

    const createdServices = await Service.insertMany(prepared);
    for (const service of createdServices) {
      await emitStorefrontSync(req.user, 'insert', service);
    }

    res.status(201).json({
      message: `${createdServices.length} services created successfully`,
      services: createdServices,
    });
  } catch (error) {
    console.error('Bulk create services error:', error.message);
    res.status(error.status || (error.name === 'ValidationError' ? 400 : 500)).json({
      message: error.status === 400 ? error.message : 'Failed to create services',
      error: error.message,
    });
  }
};

module.exports = exports;
