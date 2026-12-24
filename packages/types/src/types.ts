import z from "zod";

export const DutySchema = z.any();
export type DutyType = z.infer<typeof DutySchema>;

export const LapSchema = z.object({
  id: z.string(),
  resultId: z.string(),
  time: z.number(),
});
export type LapType = z.infer<typeof LapSchema>;

export const flagSchema = z.object({
  id: z.string(),
  name: z.string(),
  s3key: z.string(),
});
export type Flag = z.infer<typeof flagSchema>;

export const BuoySchema = z.object({
  id: z.string(),
  name: z.string(),
  orgId: z.string(),
  lat: z.number(),
  lon: z.number(),
  isMoveable: z.boolean(),
  isStartLine: z.boolean(),
  trackerId: z.string().nullable(),
});

export type BuoyType = z.infer<typeof BuoySchema>;

export const courseBuoySchema = z.object({
  id: z.string(),
  order: z.number(),
  side: z.string(),
  buoy: BuoySchema,
});

export type CourseBuoyType = z.infer<typeof courseBuoySchema>;

export const ResultSchema = z.object({
  id: z.string(),
  fleetId: z.string(),
  Helm: z.string(),
  Crew: z.string(),
  userId: z.string().nullable().optional(),
  trackableParticipantId: z.string().nullable(),
  activityId: z.string().nullable(),
  SailNumber: z.string(),
  finishTime: z.number(),
  numberLaps: z.number(),
  laps: LapSchema.array(),
  CorrectedTime: z.number(),
  PursuitPosition: z.number(),
  HandicapPosition: z.number(),
  resultCode: z.string(),
  boat: z.any().optional(), //need to define BoatSchema
});
export type ResultType = z.infer<typeof ResultSchema>;

export const FleetSettingsSchema = z.object({
  id: z.string(),
  name: z.string(),
  start: z.number(),
  boats: z.array(z.any()),
  classFlag: flagSchema,
  preparatoryFlag: flagSchema,
});
export type FleetSettingsType = z.infer<typeof FleetSettingsSchema>;

export const FleetSchema = z.object({
  id: z.string(),
  raceId: z.string(),
  startTime: z.number(),
  recalls: z.number(),
  fleetSettings: FleetSettingsSchema,
  results: z.array(ResultSchema).optional(),
});
export type FleetType = z.infer<typeof FleetSchema>;

export const SeriesSchema = z.object({
  id: z.string(),
  name: z.string(),
  orgId: z.string(),
  settings: z.any().optional(),
  races: z.any().optional(),
  fleetSettings: z.any().optional(),
  startSequence: z.string(),
  tags: z
    .object({
      id: z.string(),
      name: z.string(),
    })
    .array(),
});
export type SeriesType = z.infer<typeof SeriesSchema>;

export const RaceSchema = z.object({
  id: z.string(),
  number: z.number(),
  sequenceStartTime: z.number(),
  Time: z.string(),
  Duties: DutySchema.optional(),
  Type: z.string(),
  fleets: z.array(FleetSchema),
  seriesId: z.string(),
  trackableEventId: z.string().nullable().optional(),
  series: z.lazy(() => SeriesSchema.optional()),
  courseBuoys: z.array(courseBuoySchema).optional(),
});
export type RaceType = z.infer<typeof RaceSchema>;

export const GlobalConfigSchema = z.object({
  demoClubId: z.string(),
  demoSeriesId: z.string(),
  demoDataId: z.string(),
  demoUUID: z.string(),
});
export type GlobalConfigInputType = z.infer<typeof GlobalConfigSchema>;

export const SeriesSettingsSchema = z.object({
  numberToCount: z.number(),
  pursuitLength: z.number(),
  recallToBack: z.boolean(),
});
export type SeriesSettingsInputType = z.infer<typeof SeriesSettingsSchema>;

export const FlagStatusSchema = z.object({
  flag: z.string(),
  status: z.boolean(),
});
export type FlagStatusInputType = z.infer<typeof FlagStatusSchema>;

export type RaceSettingsType = {
  numberToCount: number;
};

export const BoatSchema = z.object({
  id: z.string(),
  name: z.string(),
  crew: z.number(),
  py: z.number(),
  pursuitStartTime: z.number(),
  // Set on a club's own boat, empty on a standard one.
  orgId: z.string().nullable().optional(),
});
export type BoatType = z.infer<typeof BoatSchema>;

export const StandardBoatSchema = z.object({
  id: z.string(),
  name: z.string(),
  crew: z.number(),
  py: z.number(),
});
export type StandardBoatType = z.infer<typeof StandardBoatSchema>;

export const OrgDataSchema = z.object({
  id: z.string(),
  planName: z.string().nullable(),
  subscriptionStatus: z.string().nullable(),
  defaultPursuitLength: z.number(),
  trackableEnabled: z.boolean(),
  trackableOrgId: z.string().nullable(),
  organizationId: z.string(),
  duties: z.array(DutySchema).optional(),
  defaultClassFlag: flagSchema,
  defaultPreparatoryFlag: flagSchema,
});

export type OrgDataType = z.infer<typeof OrgDataSchema>;

export const OrgSchema = z.object({
  id: z.string(),
  name: z.string(),
  logo: z.string().nullable(),
  slug: z.string(),
  stripeCustomerId: z.string().optional().nullable(),
  orgData: OrgDataSchema.optional(),
});
export type Org = z.infer<typeof OrgSchema>;

export const UserSchema = z.object({
  id: z.string(),
  name: z.string(),
  startPage: z.string().optional(),
  email: z.string().nullable(),
  emailVerified: z.boolean().optional(),
  image: z.string().nullable().optional(),
  createdAt: z.date().optional(),
  updatedAt: z.date().optional(),
});
export type UserType = z.infer<typeof UserSchema>;

export const ReducedUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  image: z.string().nullable().optional(),
});
export type ReducedUserType = z.infer<typeof ReducedUserSchema>;

export const userFavouriteOrgsSchema = z.object({
  orgId: z.string(),
  organization: OrgSchema,
});
export type userFavouriteOrgsType = z.infer<typeof userFavouriteOrgsSchema>;

export const signOnProfileSchema = z.object({
  id: z.string(),
  userId: z.string(),
  Helm: z.string(),
  Crew: z.string(),
  Boat: StandardBoatSchema,
  SailNumber: z.string(),
});
export type SignOnProfile = z.infer<typeof signOnProfileSchema>;

export const MemberSchema = z.object({
  user: UserSchema,
  id: z.string(),
  organizationId: z.string(),
  role: z.string(),
  createdAt: z.date(),
});
export type Member = z.infer<typeof MemberSchema>;

export const TeamSchema = z.object({
  id: z.string(),
  name: z.string(),
  organizationId: z.string(),
  createdAt: z.date(),
  updatedAt: z.date().optional(),
});
export type Team = z.infer<typeof TeamSchema>;

export type TrackerDataType = {
  trackerID: string;
  name: string;
  status?: string;
  details?: {
    orgID?: string;
    position?: {
      lat: number;
      lon: number;
      timestamp?: number;
    };
    battery?: number;
    gps?: string;
  };
};

export const PositionSchema = z.object({
  lat: z.number(),
  lon: z.number(),
  timestamp: z.number(),
});
export type Position = z.infer<typeof PositionSchema>;

/** Direction the wind blows FROM (degrees true) at a point in time. */
export const WindSampleSchema = z.object({
  timestamp: z.number(),
  direction: z.number(),
});
export type WindSample = z.infer<typeof WindSampleSchema>;

export const ManoeuvreSchema = z.object({
  // penalty: a full circle (bow and stern both through the wind)
  // rounding: a turn at a course mark, or (when the race has no marks) a big course change that crosses neither the wind nor dead downwind
  type: z.enum(["tack", "gybe", "penalty", "rounding"]),
  timestamp: z.number(),
  lat: z.number(),
  lon: z.number(),
  headingBefore: z.number(),
  headingAfter: z.number(),
  turnAngle: z.number().optional(), // signed degrees actually turned, + = to starboard; can exceed 180
  speedBefore: z.number(), // m/s, just before the boat starts turning
  speedAfter: z.number(), // m/s, just after it finishes turning
  markName: z.string().optional(), // rounding: the course mark rounded, when the race has marks
  via: z.enum(["tack", "gybe"]).optional(), // rounding: the boat tacked or gybed round the mark
  inferred: z.boolean().optional(), // rounding: guessed from the track alone, no mark data
});
export type Manoeuvre = z.infer<typeof ManoeuvreSchema>;

/** Part of a lap between two marks (or the start/finish line). */
export const ActivityLegSchema = z.object({
  from: z.string(), // mark name, or "Start/finish"
  to: z.string(),
  start: z.number(), // ms
  end: z.number(), // ms
  duration: z.number(), // ms
  distance: z.number(), // metres sailed
  avgSpeed: z.number(), // m/s along the track
  courseDistance: z.number().nullable(), // metres in a straight line between the marks
  tacks: z.number(),
  gybes: z.number(),
  // Point of sail from the direction between the marks and the wind
  kind: z.enum(["upwind", "reach", "downwind", "unknown"]),
});
export type ActivityLeg = z.infer<typeof ActivityLegSchema>;

/** A lap found in an activity's GPS track (not a race result lap). */
export const ActivityLapSchema = z.object({
  race: z.number(), // 1-based; a long break between laps starts a new race
  number: z.number(), // 1-based within the race
  start: z.number(), // ms
  end: z.number(), // ms
  duration: z.number(), // ms
  distance: z.number(), // metres sailed
  avgSpeed: z.number(), // m/s
  tacks: z.number(),
  gybes: z.number(),
  legs: z.array(ActivityLegSchema).optional(),
});
export type ActivityLap = z.infer<typeof ActivityLapSchema>;

/** A course mark for an activity: from the race, placed by the user, or inferred from the track. */
export const ActivityMarkSchema = z.object({
  name: z.string(),
  lat: z.number(),
  lon: z.number(),
});
export type ActivityMark = z.infer<typeof ActivityMarkSchema>;

export const LapAnalysisSchema = z.object({
  // How lap boundaries were found: start/finish line, first course mark, a mark inferred from the track, or not at all
  method: z.enum(["startLine", "courseMark", "inferredMark", "none"]),
  mark: z
    .object({ name: z.string().nullable(), lat: z.number(), lon: z.number() })
    .nullable(),
  laps: z.array(ActivityLapSchema),
  // Course marks used, in course order (laps are timed at the first), and where they came from
  marks: z.array(ActivityMarkSchema).optional(),
  marksSource: z.enum(["race", "user", "inferred", "none"]).optional(),
});
export type LapAnalysis = z.infer<typeof LapAnalysisSchema>;

export const ActivityAnalysisSchema = z.object({
  id: z.string(),
  distance: z.number(),
  maxSpeed: z.number(),
  segments: z.any(),
  laps: z.any(), // LapAnalysis (older analyses: {})
  windDirection: z.number().nullable().optional(),
  // Stored as JSON columns; shapes are WindSample[] and Manoeuvre[]
  wind: z.any().optional(),
  manoeuvres: z.any().optional(),
});

export const ActivityLikeSchema = z.object({
  id: z.string(),
  activityId: z.string(),
  user: ReducedUserSchema,
  createdAt: z.date(),
});

export const ActivitySchema = z.object({
  id: z.string(),
  user: ReducedUserSchema,
  s3Key: z.string().nullable(),
  createdAt: z.date(),
  startTime: z.number().nullable(),
  endTime: z.number().nullable(),
  type: z.string(),
  activityAnalysis: ActivityAnalysisSchema.nullable().optional(),
  position: z.array(PositionSchema).nullable().optional(),
  result: ResultSchema.nullable().optional(),
  likes: ActivityLikeSchema.array(),
  title: z.string(),
  description: z.string(),
  // Marks the user placed or adjusted (JSON, ActivityMark[]); null = use the race's or inferred marks
  courseMarks: z.any().optional(),
});
export type Activity = z.infer<typeof ActivitySchema>;

export const FollowSchema = z.object({
  following: UserSchema,
  follower: UserSchema,
});
export type Follow = z.infer<typeof FollowSchema>;

export const stripeSchema = z.object({
  customerId: z.string(),
  subscriptionId: z.string().nullable(),
  productId: z.string().nullable(),
  planName: z.string().nullable(),
  subscriptionStatus: z.string().nullable(),
  updatedAt: z.string().nullable(),
});
export type Stripe = z.infer<typeof stripeSchema>;

export const invitationSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  organizationName: z.string().optional(),
  email: z.string(),
  expiresAt: z.date(),
  inviterId: z.string(),
  role: z.string(),
  status: z.string(),
  teamId: z.string().optional(),
});
export type Invitation = z.infer<typeof invitationSchema>;

////////// Trackable types //////////

export const WaypointSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  name: z.string(),
  lat: z.number(),
  lon: z.number(),
  radius: z.number(),
  sequence: z.number(),
  isDeleted: z.boolean(),
});
export type Waypoint = z.infer<typeof WaypointSchema>;

export const DeviceSchema = z.object({
  id: z.string(),
  name: z.string(),
  isDeleted: z.boolean(),
  product: z.any().optional().nullable(),
  firmwareVersion: z.any().optional().nullable(),
});
export type Device = z.infer<typeof DeviceSchema>;

export const TrackerSchema = z.object({
  id: z.string(),
  position: PositionSchema,
  battery: z.number().optional(),
  gps: z.number().optional(),
  chargeStatus: z.number().optional(),
  timestamp: z.number().optional(),
});
export type Tracker = z.infer<typeof TrackerSchema>;

export const TEventSchema = z.object({
  id: z.string(),
  organisation: z.any(),
  name: z.string(),
  eventType: z.number(),
  startTime: z.number().optional(),
  endTime: z.number().optional(),
  waypoints: z.array(z.any()),
  participants: z.array(z.any()),
  isSailviz: z.boolean(),
  isRunning: z.boolean(),
  isDeleted: z.boolean(),
});
export type TEvent = z.infer<typeof TEventSchema>;

export const ParticipantSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  name: z.string().nullable(),
  data: z.any(),
  isDeleted: z.boolean(),
  Device: DeviceSchema.nullable(),
  position: z.array(PositionSchema).optional(),
});
export type Participant = z.infer<typeof ParticipantSchema>;
