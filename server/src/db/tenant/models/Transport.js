import mongoose from 'mongoose';
import { registerTenantModel } from '../registry.js';

/** Transport masters (FR-031): buses, stoppages and modes of transport. */
export const busSchema = new mongoose.Schema(
  {
    busNumber: { type: String, required: true, trim: true, maxlength: 30 },
    nameKey: { type: String, required: true, unique: true },
    registrationNo: { type: String, trim: true, uppercase: true, maxlength: 20 },
    driverName: { type: String, trim: true, maxlength: 120 },
    driverPhone: { type: String, trim: true, maxlength: 20 },
    capacity: { type: Number, min: 1, max: 200 },
    routeNotes: { type: String, trim: true, maxlength: 300 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, collection: 'buses' }
);

export const stoppageSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    nameKey: { type: String, required: true, unique: true },
    busId: { type: mongoose.Schema.Types.ObjectId, default: null },
    // Suggested monthly transport fee for students at this stop (fees use it from Phase 4).
    defaultMonthlyFeePaise: { type: Number, min: 0, validate: Number.isSafeInteger },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, collection: 'stoppages' }
);

export const transportModeSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 40 },
    nameKey: { type: String, required: true, unique: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, collection: 'transport_modes' }
);

registerTenantModel('Bus', busSchema);
registerTenantModel('Stoppage', stoppageSchema);
registerTenantModel('TransportMode', transportModeSchema);
