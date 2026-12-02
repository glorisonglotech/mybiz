const Location = require('../models/location');

/**
 * Location Controller
 * Handles CRUD operations for business locations with real-time data.
 * Every query is scoped to the authenticated user's business.
 */

const stripProtected = (body = {}) => {
  const { businessId, userId, _id, ...rest } = body;
  return rest;
};

// Create a new location
exports.createLocation = async (req, res) => {
  try {
    const location = new Location({
      ...stripProtected(req.body),
      businessId: req.businessId,
      userId: req.user._id,
    });
    await location.save();

    res.status(201).json({
      message: 'Location created successfully',
      location,
    });
  } catch (error) {
    console.error('Error creating location:', error.message);
    res.status(error.name === 'ValidationError' ? 400 : 500).json({ error: error.message });
  }
};

// Get all locations of the current business
exports.getAllLocations = async (req, res) => {
  try {
    const locations = await Location.find({ businessId: req.businessId }).sort({ createdAt: -1 });
    res.json(locations);
  } catch (error) {
    console.error('Error fetching locations:', error.message);
    res.status(500).json({ error: error.message });
  }
};

// Get a single location by ID
exports.getLocationById = async (req, res) => {
  try {
    const location = await Location.findOne({
      _id: req.params.id,
      businessId: req.businessId,
    });

    if (!location) {
      return res.status(404).json({ error: 'Location not found' });
    }

    res.json(location);
  } catch (error) {
    console.error('Error fetching location:', error.message);
    res.status(error.name === 'CastError' ? 404 : 500).json({ error: 'Location not found' });
  }
};

// Update a location
exports.updateLocation = async (req, res) => {
  try {
    const location = await Location.findOneAndUpdate(
      { _id: req.params.id, businessId: req.businessId },
      stripProtected(req.body),
      { new: true, runValidators: true }
    );

    if (!location) {
      return res.status(404).json({ error: 'Location not found' });
    }

    res.json({
      message: 'Location updated successfully',
      location,
    });
  } catch (error) {
    console.error('Error updating location:', error.message);
    res.status(error.name === 'ValidationError' ? 400 : 500).json({ error: error.message });
  }
};

// Delete a location
exports.deleteLocation = async (req, res) => {
  try {
    const location = await Location.findOneAndDelete({
      _id: req.params.id,
      businessId: req.businessId,
    });

    if (!location) {
      return res.status(404).json({ error: 'Location not found' });
    }

    res.json({ message: 'Location deleted successfully' });
  } catch (error) {
    console.error('Error deleting location:', error.message);
    res.status(500).json({ error: error.message });
  }
};

// Get location statistics
exports.getLocationStats = async (req, res) => {
  try {
    const locations = await Location.find({ businessId: req.businessId });

    const stats = {
      totalLocations: locations.length,
      activeLocations: locations.filter((loc) => loc.status === 'active').length,
      totalEmployees: locations.reduce((sum, loc) => sum + loc.employees, 0),
      totalInventory: locations.reduce((sum, loc) => sum + loc.inventory, 0),
      totalRevenue: locations.reduce((sum, loc) => sum + loc.dailyRevenue, 0),
      averagePerformance:
        locations.length > 0
          ? Math.round(locations.reduce((sum, loc) => sum + loc.performance, 0) / locations.length)
          : 0,
    };

    res.json(stats);
  } catch (error) {
    console.error('Error fetching location stats:', error.message);
    res.status(500).json({ error: error.message });
  }
};

// Seed default locations
exports.seedDefaultLocations = async (req, res) => {
  try {
    const existingLocations = await Location.find({ businessId: req.businessId });
    if (existingLocations.length > 0) {
      return res.status(400).json({
        error: 'Locations already exist. Cannot seed defaults.',
        count: existingLocations.length,
      });
    }

    // Default locations data (tenant and owner are added below, never taken from the client)
    const defaultLocations = [
      {
        name: 'Main Store',
        address: '123 Business Street',
        city: 'Nairobi',
        state: 'Nairobi County',
        zipCode: '00100',
        phone: '+254 700 123 456',
        email: 'main@mybiz.com',
        manager: 'John Doe',
        operatingHours: '8:00 AM - 8:00 PM',
        status: 'active',
        employees: 12,
        inventory: 450,
        description: 'Main flagship store location',
        dailyRevenue: 15420,
        dailyOrders: 23,
        dailyCustomers: 156,
        performance: 94,
      },
      {
        name: 'Westlands Branch',
        address: '456 Westlands Avenue',
        city: 'Nairobi',
        state: 'Nairobi County',
        zipCode: '00600',
        phone: '+254 700 789 012',
        email: 'westlands@mybiz.com',
        manager: 'Jane Smith',
        operatingHours: '9:00 AM - 7:00 PM',
        status: 'active',
        employees: 8,
        inventory: 320,
        description: 'Westlands shopping district branch',
        dailyRevenue: 12300,
        dailyOrders: 18,
        dailyCustomers: 124,
        performance: 87,
      },
      {
        name: 'Mombasa Outlet',
        address: '789 Moi Avenue',
        city: 'Mombasa',
        state: 'Mombasa County',
        zipCode: '80100',
        phone: '+254 700 345 678',
        email: 'mombasa@mybiz.com',
        manager: 'Peter Wilson',
        operatingHours: '8:30 AM - 6:30 PM',
        status: 'maintenance',
        employees: 6,
        inventory: 180,
        description: 'Coastal region outlet',
        dailyRevenue: 0,
        dailyOrders: 0,
        dailyCustomers: 0,
        performance: 45,
      },
      {
        name: 'Kisumu Branch',
        address: '321 Oginga Odinga Street',
        city: 'Kisumu',
        state: 'Kisumu County',
        zipCode: '40100',
        phone: '+254 700 456 789',
        email: 'kisumu@mybiz.com',
        manager: 'Mary Johnson',
        operatingHours: '8:00 AM - 7:00 PM',
        status: 'active',
        employees: 10,
        inventory: 280,
        description: 'Western region branch',
        dailyRevenue: 9800,
        dailyOrders: 15,
        dailyCustomers: 98,
        performance: 82,
      },
      {
        name: 'Eldoret Hub',
        address: '567 Uganda Road',
        city: 'Eldoret',
        state: 'Uasin Gishu County',
        zipCode: '30100',
        phone: '+254 700 567 890',
        email: 'eldoret@mybiz.com',
        manager: 'David Kipchoge',
        operatingHours: '7:00 AM - 8:00 PM',
        status: 'active',
        employees: 9,
        inventory: 310,
        description: 'Rift Valley logistics hub',
        dailyRevenue: 11200,
        dailyOrders: 19,
        dailyCustomers: 142,
        performance: 90,
      },
      {
        name: 'Nakuru Center',
        address: '234 Kenyatta Avenue',
        city: 'Nakuru',
        state: 'Nakuru County',
        zipCode: '20100',
        phone: '+254 700 234 567',
        email: 'nakuru@mybiz.com',
        manager: 'Sarah Wanjiru',
        operatingHours: '8:00 AM - 7:00 PM',
        status: 'active',
        employees: 7,
        inventory: 220,
        description: 'Central region retail center',
        dailyRevenue: 8500,
        dailyOrders: 14,
        dailyCustomers: 89,
        performance: 78,
      },
    ];

    const createdLocations = await Location.insertMany(
      defaultLocations.map((location) => ({
        ...location,
        businessId: req.businessId,
        userId: req.user._id,
      }))
    );

    console.log(`✅ Seeded ${createdLocations.length} default locations for business ${req.businessId}`);

    res.status(201).json({
      message: 'Default locations seeded successfully',
      count: createdLocations.length,
      locations: createdLocations,
    });
  } catch (error) {
    console.error('Error seeding default locations:', error.message);
    res.status(500).json({ error: error.message });
  }
};
