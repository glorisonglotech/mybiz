const TeamMember = require('../models/team');

/** Fields a client may never assign: tenant and owner come from the session. */
const stripProtected = (body = {}) => {
  const { businessId, userId, _id, ...rest } = body;
  return rest;
};

// Create a new team member
exports.createTeamMember = async (req, res) => {
  try {
    const teamMember = new TeamMember({
      ...stripProtected(req.body),
      businessId: req.businessId,
      userId: req.user._id,
    });

    await teamMember.save();
    res.status(201).json(teamMember);
  } catch (error) {
    res.status(error.name === 'ValidationError' ? 400 : 500).json({ error: error.message });
  }
};

// Aggregated team statistics for the current business
// (the client calls GET /api/team/stats; must stay before /:id)
exports.getTeamStats = async (req, res) => {
  try {
    const businessId = req.businessId;

    const [summary] = await TeamMember.aggregate([
      { $match: { businessId } },
      {
        $group: {
          _id: null,
          totalEmployees: { $sum: 1 },
          activeEmployees: {
            $sum: { $cond: [{ $eq: ['$status', 'Active'] }, 1, 0] },
          },
          monthlyPayroll: {
            $sum: {
              $cond: [{ $eq: ['$status', 'Active'] }, { $ifNull: ['$salary', 0] }, 0],
            },
          },
        },
      },
    ]);

    const byRole = await TeamMember.aggregate([
      { $match: { businessId } },
      { $group: { _id: '$role', count: { $sum: 1 } } },
      { $sort: { count: -1, _id: 1 } },
    ]);

    res.json({
      totalEmployees: summary?.totalEmployees || 0,
      activeEmployees: summary?.activeEmployees || 0,
      monthlyPayroll: summary?.monthlyPayroll || 0,
      departments: byRole.map((row) => ({ name: row._id, count: row.count })),
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Get all team members of the current business
exports.getAllTeamMembers = async (req, res) => {
  try {
    const filter = { businessId: req.businessId };
    if (req.query.status) filter.status = req.query.status;

    const teamMembers = await TeamMember.find(filter)
      .populate('userId')
      .populate('assignedLocation', 'name address city type');
    res.json(teamMembers);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Get a single team member by ID (only if it belongs to the current business)
exports.getTeamMemberById = async (req, res) => {
  try {
    const teamMember = await TeamMember.findOne({
      _id: req.params.id,
      businessId: req.businessId,
    })
      .populate('userId')
      .populate('assignedLocation', 'name address city type');
    if (!teamMember) {
      return res.status(404).json({ error: 'Team member not found' });
    }
    res.json(teamMember);
  } catch (error) {
    res.status(error.name === 'CastError' ? 404 : 500).json({ error: 'Team member not found' });
  }
};

// Update a team member
exports.updateTeamMember = async (req, res) => {
  try {
    const teamMember = await TeamMember.findOneAndUpdate(
      { _id: req.params.id, businessId: req.businessId },
      stripProtected(req.body),
      { new: true, runValidators: true }
    );
    if (!teamMember) {
      return res.status(404).json({ error: 'Team member not found' });
    }
    res.json(teamMember);
  } catch (error) {
    res.status(error.name === 'ValidationError' ? 400 : 500).json({ error: error.message });
  }
};

// Delete a team member
exports.deleteTeamMember = async (req, res) => {
  try {
    const teamMember = await TeamMember.findOneAndDelete({
      _id: req.params.id,
      businessId: req.businessId,
    });
    if (!teamMember) {
      return res.status(404).json({ error: 'Team member not found' });
    }
    res.json({ message: 'Team member deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};
