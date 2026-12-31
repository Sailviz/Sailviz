// contract.ts
import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";
import * as Types from "@sailviz/types";
import * as Trackable from "@trackable/contract";

const SavedResultSchema = Types.ResultSchema.extend({
  // The entry was saved, but this stopped Trackable being told. Null if nothing did.
  trackingError: z.string().nullable(),
});

const TrackableConnectionSchema = z.object({
  // Turned on for the club by a platform admin.
  enabled: z.boolean(),
  // The key's first characters, to tell keys apart. The key is never sent out.
  keyStart: z.string().nullable(),
  updatedAt: z.date().nullable(),
});

// Anyone can send these, so only what names need. Letters of any language.
const PhoneNameSchema = z
  .string()
  .trim()
  .max(60)
  .regex(/^[\p{L}\p{M}\p{N} .,'’&()/-]*$/u);

// The secret a phone makes for each entry.
const PhoneTokenSchema = z.string().regex(/^[0-9a-f]{64}$/);

// What a race's live map is sent. Public, so nothing here about the trackers.
const LiveRaceMessageSchema = z.discriminatedUnion("type", [
  // Sent first, and again whenever tracking starts or stops, or the connection
  // to Trackable drops or comes back. Replaces everything before it.
  z.object({
    type: z.literal("snapshot"),
    // Null for a race that isn't tracked.
    status: Trackable.TEventSchema.shape.status.nullable(),
    // Seconds between reports.
    positionRate: z.number(),
    // False while SailViz can't reach Trackable.
    connected: z.boolean(),
    // The server's time (ms), as the viewer's clock may be wrong.
    now: z.number(),
    boats: z.array(
      z.object({
        resultId: z.string(),
        // The last minute, oldest first.
        positions: z.array(Trackable.PositionSchema),
      }),
    ),
  }),
  z.object({
    type: z.literal("position"),
    resultId: z.string(),
    position: Trackable.PositionSchema,
  }),
]);
export type LiveRaceMessage = z.infer<typeof LiveRaceMessageSchema>;

// A horn's hardware id, as it reports it. People may type it in lower case, or with
// separators.
const HornSerialSchema = z
  .string()
  .transform((serial) => serial.replace(/[\s:-]/g, "").toUpperCase())
  .pipe(
    z
      .string()
      .regex(
        /^[0-9A-F]{12}$/,
        "Serial numbers are 12 letters (A-F) and digits",
      ),
  );

const HornSchema = z.object({
  serialNumber: z.string(),
  name: z.string(),
  // Connected to the API right now.
  connected: z.boolean(),
});

export const ORPCcontract = {
  lap: {
    global: oc.output(z.number()),
    create: oc
      .input(z.object({ resultId: z.string(), time: z.number() }))
      .output(Types.LapSchema),
    delete: oc.input(z.object({ lapId: z.string() })).output(Types.LapSchema),
  },
  stripe: {
    find: oc
      .input(z.object({ stripeCustomerId: z.string() }))
      .output(Types.stripeSchema),
    update: oc.input(Types.stripeSchema).output(Types.stripeSchema),
    // Only the club's own members get the Stripe ids.
    org: oc
      .input(z.object({ orgId: z.string() }))
      .output(z.union([Types.stripeSchema, Types.publicStripeSchema])),
  },
  buoy: {
    session: oc.output(z.array(Types.BuoySchema)),
    update: oc.input(Types.BuoySchema).output(Types.BuoySchema),
    delete: oc.input(z.object({ boatId: z.string() })).output(Types.BuoySchema),
    create: oc
      .input(
        z.object({
          name: z.string(),
          isMoveable: z.boolean(),
          isStartLine: z.boolean(),
        }),
      )
      .output(Types.BuoySchema),
  },
  series: {
    find: oc
      .input(z.object({ seriesId: z.string() }))
      .output(Types.SeriesSchema),
    club: oc
      .input(
        z.object({
          orgId: z.string(),
          page: z.number(),
          pageSize: z.number(),
          search: z.string().nullable(),
          tags: z.string().nullable(),
        }),
      )
      .output(
        z.object({
          seriesCount: z.number(),
          series: z.array(Types.SeriesSchema),
        }),
      ),
    create: oc
      .input(
        z.object({
          orgId: z.string(),
          name: z.string(),
          startSequence: z.string().optional(),
        }),
      )
      .output(Types.SeriesSchema),
    delete: oc
      .input(z.object({ seriesId: z.string() }))
      .output(Types.SeriesSchema),
    update: oc
      .input(
        z.object({
          id: z.string(),
          settings: z.any().optional(),
          name: z.string().optional(),
          startSequence: z.string().optional(),
        }),
      )
      .output(Types.SeriesSchema),
    tags: {
      update: oc
        .input(
          z.object({
            seriesId: z.string(),
            orgId: z.string(),
            tags: z.string().array(),
          }),
        )
        .output(Types.SeriesSchema),
    },
  },
  organization: {
    session: oc.output<typeof Types.OrgSchema>(Types.OrgSchema),
    update: oc.input(Types.OrgSchema).output(Types.OrgSchema),
    all: oc.output(z.array(Types.OrgSchema)),
    create: oc.input(z.object({ name: z.string() })).output(Types.OrgSchema),
    find: oc.input(z.object({ orgId: z.string() })).output(Types.OrgSchema),
    name: oc.input(z.object({ orgName: z.string() })).output(Types.OrgSchema),
    findByStripeCustomerId: oc
      .input(z.object({ stripeCustomerId: z.string() }))
      .output(Types.OrgSchema),
    orgData: {
      update: oc.input(Types.OrgDataSchema).output(Types.OrgDataSchema),
    },
    duties: {
      create: oc.output(Types.DutySchema),
      update: oc.input(Types.DutySchema).output(Types.DutySchema),
    },
    buoys: {
      session: oc.output(z.array(Types.BuoySchema)),
    },
  },
  image: {
    createUploadUrl: oc
      .input(
        z.object({
          ownerType: z.enum(["user", "organisation", "public"]),
          category: z.enum(["flag", "banner", "logo"]),
        }),
      )
      .output(
        z.object({
          uploadUrl: z.string(),
          id: z.string(),
          key: z.string(),
        }),
      ),
    saveMetadata: oc
      .input(
        z.object({
          // The id from createUploadUrl. The server works out the file name.
          id: z.uuid(),
          ownerType: z.enum(["user", "organisation", "public"]),
          category: z.enum(["flag", "banner", "logo"]),
        }),
      )
      .output(z.any()),
    getURL: oc
      .input(
        z.object({
          s3key: z.string(),
        }),
      )
      .output(z.string()),
    orgBanner: oc
      .input(z.object({ orgId: z.string() }))
      .output(z.string().nullable()),
  },
  fleet: {
    find: oc
      .input(z.object({ fleetId: z.string() }))
      .output<typeof Types.FleetSchema>(Types.FleetSchema),
    update: oc.input(Types.FleetSchema).output(Types.FleetSchema),
    settings: {
      create: oc.input(z.object({ seriesId: z.string() })).output(z.any()),
      find: oc.input(z.object({ seriesId: z.string() })).output(z.any()),
      delete: oc
        .input(z.object({ fleetSettingsId: z.string() }))
        .output(z.any()),
      update: oc
        .input(Types.FleetSettingsSchema)
        .output(Types.FleetSettingsSchema),
    },
    exportResults: oc.input(z.object({ fleetId: z.string() })).output(z.file()),
  },
  boat: {
    standard: {
      all: oc.output(z.array(Types.StandardBoatSchema)),
      find: oc
        .input(z.object({ boatId: z.string() }))
        .output(Types.StandardBoatSchema),
      update: oc
        .input(Types.StandardBoatSchema)
        .output(Types.StandardBoatSchema),
      create: oc
        .input(
          z.object({
            name: z.string(),
            crew: z.number(),
            py: z.number(),
          }),
        )
        .output(Types.StandardBoatSchema),
      delete: oc
        .input(z.object({ boatId: z.string() }))
        .output(Types.StandardBoatSchema),
    },
    org: {
      create: oc
        .input(
          z.object({
            name: z.string(),
            crew: z.number(),
            py: z.number(),
          }),
        )
        .output(Types.BoatSchema),
      session: oc.output(z.array(Types.BoatSchema)),
      all: oc
        .input(z.object({ orgId: z.string() }))
        .output(z.array(Types.BoatSchema)),
      update: oc.input(Types.BoatSchema).output(Types.BoatSchema),
      delete: oc
        .input(z.object({ boatId: z.string() }))
        .output(Types.BoatSchema),
    },
  },
  race: {
    find: oc.input(z.object({ raceId: z.string() })).output(Types.RaceSchema),
    today: oc
      .input(z.object({ orgId: z.string() }))
      .output(z.array(Types.RaceSchema)),
    org: oc
      .input(
        z.object({
          orgId: z.string(),
          page: z.number(),
          pageSize: z.number(),
          date: z.string(),
          historical: z.boolean(),
        }),
      )
      .output(
        z.object({ races: z.array(Types.RaceSchema), count: z.number() }),
      ),
    update: oc
      .input(
        z.object({
          id: z.string(),
          number: z.number().optional(),
          sequenceStartTime: z.number().optional(),
          Time: z.string().optional(),
          Duties: Types.DutySchema.optional(),
          Type: z.string().optional(),
        }),
      )
      .output(Types.RaceSchema),
    delete: oc.input(z.object({ id: z.string() })).output(Types.RaceSchema),
    // Keeps the entries and laps, but the race no longer counts. Also stops its
    // tracking; stopError says why if that failed.
    abandon: oc
      .input(z.object({ id: z.string() }))
      .output(z.object({ stopError: z.string().nullable() })),
    create: oc
      .input(
        z.object({
          seriesId: z.string(),
        }),
      )
      .output(Types.RaceSchema),
    course: {
      add: oc
        .input(
          z.object({
            buoyId: z.string(),
            order: z.number(),
            raceId: z.string(),
            side: z.string(),
          }),
        )
        .output(Types.courseBuoySchema),
      update: oc.input(Types.courseBuoySchema).output(Types.courseBuoySchema),
      delete: oc
        .input(z.object({ courseBuoyId: z.string() }))
        .output(Types.courseBuoySchema),
      // Moves the course's moveable buoys to where their trackers are. Only
      // before the race starts. Takes a few seconds.
      updatePositions: oc.input(z.object({ raceId: z.string() })).output(
        z.object({
          // How many Trackable gateways the request reached.
          gateways: z.number(),
          buoys: z.array(
            z.object({
              name: z.string(),
              outcome: z.enum([
                "updated",
                // Asked to turn its GPS on; it can be asked again in a minute.
                "waking",
                "noReply",
                "noTracker",
                "unknownTracker",
              ]),
              // When the position now in use was measured, or typed in.
              positionAt: z.date().nullable(),
            }),
          ),
        }),
      ),
    },
  },
  // Signing on from a phone, at /c/<slug>. Public, so nothing here about other
  // people's entries, the club's members or its trackers.
  signOn: {
    club: oc.input(z.object({ slug: z.string() })).output(
      z.object({
        name: z.string(),
        // Whether the club has phone sign-on turned on. No races or boats if not.
        enabled: z.boolean(),
        // Today's races that haven't started.
        races: z.array(
          z.object({
            id: z.string(),
            // The series and the race's number.
            name: z.string(),
            time: z.string(),
            type: z.string(),
            fleets: z.array(z.object({ id: z.string(), name: z.string() })),
          }),
        ),
        boats: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            pursuitStartTime: z.number(),
          }),
        ),
      }),
    ),
    // The phone makes the token. Sending the same one again gives the entry it
    // already made, in case the first answer was lost.
    enter: oc
      .input(
        z.object({
          slug: z.string(),
          fleetId: z.string(),
          helm: PhoneNameSchema.min(1),
          crew: PhoneNameSchema,
          boatId: z.string(),
          sailNumber: z
            .string()
            .trim()
            .regex(/^[A-Za-z0-9 ./-]{1,15}$/),
          token: PhoneTokenSchema,
          // Link it to the account that is logged in, if there is one.
          isMine: z.boolean(),
        }),
      )
      .output(z.object({ id: z.string() })),
    // The entries these tokens were made for, if they are at this club and not
    // linked to an account yet.
    entries: oc
      .input(
        z.object({
          slug: z.string(),
          tokens: z.array(PhoneTokenSchema).max(20),
        }),
      )
      .output(
        z.array(
          z.object({
            token: z.string(),
            race: z.string(),
            isToday: z.boolean(),
            helm: z.string(),
            boat: z.string(),
            // Position or result code. Null until the race has a result.
            place: z.string().nullable(),
          }),
        ),
      ),
    // Links the entries to the account that is logged in. Each can be linked once.
    claim: oc
      .input(z.object({ tokens: z.array(PhoneTokenSchema).max(20) }))
      .output(z.object({ claimed: z.number() })),
    // Turns phone sign-on on or off for the active club. Owners only.
    setEnabled: oc.input(z.object({ enabled: z.boolean() })),
  },
  result: {
    create: oc
      .input(
        z.object({
          fleetId: z.string(),
          helm: z.string(),
          crew: z.string(),
          boat: z.object({ id: z.string() }),
          sailNumber: z.string(),
          trackerId: z.string().nullable().optional(),
        }),
      )
      .output(SavedResultSchema),
    update: oc
      .input(
        // Only the server links an entry to Trackable.
        Types.ResultSchema.omit({ trackableParticipantId: true }).extend({
          // Leave out to keep the boat's tracker, null to take it off.
          trackerId: z.string().nullable().optional(),
        }),
      )
      .output(SavedResultSchema),
    finish: oc
      .input(z.object({ id: z.string(), time: z.number() }))
      .output(z.object({ id: z.string() })),
    delete: oc.input(z.object({ id: z.string() })).output(SavedResultSchema),
  },
  user: {
    update: oc.input(Types.UserSchema).output(Types.UserSchema),
    create: oc.input(z.object({ orgId: z.string() })).output(Types.UserSchema),
    delete: oc.input(Types.UserSchema).output(Types.UserSchema),
    favouriteOrgs: oc.output(z.array(Types.userFavouriteOrgsSchema)),
    addFavourite: oc.input(z.object({ orgId: z.string() })),
    removeFavourite: oc.input(z.object({ orgId: z.string() })),
    signOnProfile: {
      all: oc.output(z.array(Types.signOnProfileSchema)),
      create: oc
        .input(
          z.object({
            Helm: z.string(),
            Crew: z.string(),
            sailNumber: z.string(),
            boatId: z.string(),
          }),
        )
        .output(Types.signOnProfileSchema),
      update: oc
        .input(Types.signOnProfileSchema)
        .output(Types.signOnProfileSchema),
      delete: oc
        .input(Types.signOnProfileSchema)
        .output(Types.signOnProfileSchema),
    },
    results: {
      all: oc
        .input(
          z.object({
            page: z.number(),
            pageSize: z.number(),
          }),
        )
        .output(
          z.object({
            resultCount: z.number(),
            results: z.array(
              z.object({
                id: z.string(),
                raceId: z.string(),
                race: z.string(),
                time: z.string(),
                club: z.object({ name: z.string(), slug: z.string() }),
                boat: z.string(),
                // Position or result code. Null until the race has a result.
                place: z.string().nullable(),
              }),
            ),
          }),
        ),
    },
    activities: {
      all: oc
        .input(
          z.object({
            page: z.number(),
            pageSize: z.number(),
          }),
        )
        .output(
          z.object({
            activityCount: z.number(),
            activities: z.array(Types.ActivitySchema),
          }),
        ),
    },
    feed: {
      get: oc
        .input(
          z.object({
            userId: z.string(),
            cursor: z.string(),
          }),
        )
        .output(z.array(Types.ActivitySchema)),
    },
  },
  globalConfig: {
    find: oc.output(Types.GlobalConfigSchema),
    update: oc.input(Types.GlobalConfigSchema).output(Types.GlobalConfigSchema),
  },
  flag: {
    standard: {
      all: oc.output(z.array(Types.flagSchema)),
      find: oc.input(z.object({ flagId: z.string() })).output(Types.flagSchema),
      update: oc.input(Types.flagSchema).output(Types.flagSchema),
      create: oc
        .input(
          z.object({
            name: z.string(),
            s3key: z.string(),
          }),
        )
        .output(Types.flagSchema),
      delete: oc
        .input(z.object({ flagId: z.string() }))
        .output(Types.flagSchema),
    },
    org: {
      custom: oc.output(z.array(Types.flagSchema)),
      all: oc.output(z.array(Types.flagSchema)),
      update: oc.input(Types.flagSchema).output(Types.flagSchema),
      delete: oc
        .input(z.object({ flagId: z.string() }))
        .output(Types.flagSchema),
      create: oc
        .input(
          z.object({
            name: z.string(),
            s3key: z.string(),
          }),
        )
        .output(Types.flagSchema),
    },
  },
  activity: {
    create: oc
      .input(
        z.object({
          userId: z.string(),
        }),
      )
      .output(
        z.object({
          id: z.string(),
        }),
      ),
    update: oc
      .input(
        z.object({
          id: z.string(),
          title: z.string().optional(),
          description: z.string().optional(),
        }),
      )
      .output(Types.ActivitySchema),
    createUploadUrl: oc
      .input(
        z.object({
          activityId: z.string(),
        }),
      )
      .output(
        z.object({
          uploadUrl: z.string(),
          key: z.string(),
        }),
      ),
    saveMetadata: oc
      .input(
        z.object({
          activityId: z.string(),
        }),
      )
      .output(Types.ActivitySchema),
    linkToResult: oc
      .input(
        z.object({
          activityId: z.string(),
          resultId: z.string(),
        }),
      )
      .output(z.any()),
    find: oc
      .input(z.object({ activityId: z.string() }))
      .output(Types.ActivitySchema),
    analyse: oc
      .input(z.object({ activityId: z.string() }))
      .output(z.object({ ok: z.boolean() })),
    // Save marks the user placed or adjusted (null clears them, back to the race's or inferred marks), then re-analyse
    setMarks: oc
      .input(
        z.object({
          activityId: z.string(),
          marks: z.array(Types.ActivityMarkSchema).nullable(),
        }),
      )
      .output(z.object({ ok: z.boolean() })),
    positions: oc
      .input(
        z.object({
          activityId: z.string(),
        }),
      )
      .output(z.array(Types.PositionSchema)),
    like: {
      create: oc
        .input(
          z.object({
            activityId: z.string(),
          }),
        )
        .output(Types.ActivityLikeSchema),
      delete: oc
        .input(
          z.object({
            id: z.string(),
          }),
        )
        .output(Types.ActivityLikeSchema),
    },
  },
  social: {
    follow: {
      create: oc
        .input(z.object({ followerId: z.string(), followingId: z.string() }))
        .output(z.any()),
      delete: oc
        .input(z.object({ followerId: z.string(), followingId: z.string() }))
        .output(z.any()),
      getFollowers: oc
        .input(z.object({ userId: z.string() }))
        .output(z.array(Types.ReducedUserSchema)),
      getFollowing: oc
        .input(z.object({ userId: z.string() }))
        .output(z.array(Types.ReducedUserSchema)),
    },
    find_users: oc
      .input(
        z.object({
          page: z.number(),
          pageSize: z.number(),
          search: z.string().nullable(),
        }),
      )
      // Anyone logged in can search, so names only, not emails.
      .output(Types.ReducedUserSchema.array()),
  },
  horn: {
    // The horns of the caller's club.
    list: oc.output(z.array(HornSchema)),
    // Sounds the club's horns, all at the same time.
    sound: oc
      .input(
        z.object({
          serialNumbers: z.array(HornSerialSchema).min(1),
          // Milliseconds.
          duration: z.number().int().min(1).max(5000),
        }),
      )
      // The horns that didn't sound: not connected, or not the club's any more.
      .output(z.object({ missed: z.array(z.string()) })),
    // Gives a connected horn to the caller's club. Club owners only.
    adopt: oc
      .input(
        z.object({
          serialNumber: HornSerialSchema,
          name: z.string().trim().min(1).max(60),
        }),
      )
      .output(HornSchema),
    // Another club can adopt it afterwards. Club owners only.
    remove: oc.input(z.object({ serialNumber: HornSerialSchema })),
    // Every horn that is connected or adopted. Platform admins only.
    all: oc.output(
      z.array(
        z.object({
          // Null while its firmware is too old to send one.
          serialNumber: z.string().nullable(),
          name: z.string().nullable(),
          clubName: z.string().nullable(),
          // Both null when it isn't connected.
          address: z.string().nullable(),
          connectedAt: z.date().nullable(),
        }),
      ),
    ),
  },
  trackable: {
    // Whether the caller's club can reach Trackable.
    status: oc.output(
      z.object({
        state: z.enum(["off", "noKey", "connected", "rejected", "unreachable"]),
      }),
    ),
    // The club's API key. Club owners only.
    connection: {
      find: oc.output(TrackableConnectionSchema),
      // Checks the key with Trackable before saving it.
      save: oc
        .input(
          z.object({
            apiKey: z
              .string()
              .trim()
              .max(200)
              .regex(/^tk_[A-Za-z0-9_-]+$/, "Trackable keys start with tk_"),
          }),
        )
        .output(TrackableConnectionSchema),
      remove: oc,
    },
    // Whether races wait for tracking before their start sequence begins. Club
    // owners only.
    setWaitToStart: oc.input(z.object({ wait: z.boolean() })),
    // Whether people outside the club can see its live maps. Club owners only.
    setPublicLiveMap: oc.input(z.object({ isPublic: z.boolean() })),
    // Platform admins only.
    setEnabled: oc.input(z.object({ orgId: z.string(), enabled: z.boolean() })),
    participant: {
      find: oc.input(z.object({ participantId: z.string() })).output(
        Trackable.ParticipantSchema.pick({
          id: true,
          eventId: true,
          name: true,
        }).extend({ trackerId: z.string().nullable() }),
      ),
    },
    event: {
      // For a race that was added while Trackable couldn't be reached.
      create: oc.input(z.object({ raceId: z.string() })),
      // Called as the start sequence begins. Doesn't throw when Trackable
      // refuses, because the race may be going ahead anyway.
      start: oc.input(z.object({ raceId: z.string() })).output(
        z.object({
          // Why tracking didn't start; null if it did.
          reason: z.string().nullable(),
          // Earlier races that still hold one of this race's trackers.
          blockedBy: z.array(
            z.object({ raceId: z.string(), name: z.string() }),
          ),
        }),
      ),
      stop: oc
        .input(z.object({ raceId: z.string() }))
        // Why tracking couldn't be stopped; null if it isn't running now.
        .output(z.object({ stopError: z.string().nullable() })),
      // Every boat's positions, oldest first, for the replay: from its tracker or
      // the GPX its sailor uploaded.
      tracks: oc.input(z.object({ raceId: z.string() })).output(
        z.object({
          // Null for a race without an event, or if Trackable can't be asked.
          status: Trackable.TEventSchema.shape.status.nullable(),
          // Why the trackers' tracks are missing; null if they aren't.
          trackingError: z.string().nullable(),
          boats: z.array(
            z.object({
              resultId: z.string(),
              // The log its tracker uploaded after the race, the sailor's GPX,
              // or the points its tracker sent live. Null if there is nothing.
              source: z.enum(["highres", "upload", "live"]).nullable(),
              // Where its laps and tacks are, if it has been analysed.
              activityId: z.string().nullable(),
              positions: z.array(Trackable.PositionSchema),
            }),
          ),
        }),
      ),
      // The laps of every boat with a tracker, timed from its track and the race's
      // course. Only to look at: the results use the recorded laps. For a pursuit
      // race also the order the boats were in when its time ran out.
      lapTimes: oc.input(z.object({ raceId: z.string() })).output(
        z.object({
          status: Trackable.TEventSchema.shape.status.nullable(),
          // Why laps can't be timed on this course; null if they can.
          problem: z.string().nullable(),
          trackingError: z.string().nullable(),
          // All times are in ms.
          // When a pursuit race's time runs out. Null for other races.
          end: z.number().nullable(),
          boats: z.array(
            z.object({
              resultId: z.string(),
              source: z.enum(["highres", "upload", "live"]).nullable(),
              // The boat's own start, which in a pursuit race depends on its class.
              start: z.number(),
              laps: z.array(
                z.object({
                  // When it ended.
                  time: z.number(),
                  // Crossed just past an end of the line.
                  wide: z.boolean(),
                }),
              ),
              // The part of its track after its start. Null if there is none.
              from: z.number().nullable(),
              to: z.number().nullable(),
              // Began so late that earlier laps may be missing.
              late: z.boolean(),
              // Has a gap that a lap could be missing in.
              gap: z.boolean(),
              // Its place among the tracked boats when a pursuit race's time ran
              // out. Null if its track doesn't say, or it retired.
              place: z.number().nullable(),
              // Result ids of the boats next to it that are too close to call.
              closeTo: z.array(z.string()),
              // Passed a mark further on, so it may be ahead of its place.
              outOfOrder: z.boolean(),
            }),
          ),
        }),
      ),
      // Turns the logs Trackable has into the sailors' activities. Normally done
      // when Trackable says one has arrived; this is for when that is missed.
      fetchTracks: oc.input(z.object({ raceId: z.string() })).output(
        z.object({
          tracked: z.number(),
          highres: z.number(),
          // Sail numbers of the boats whose logs haven't arrived.
          missing: z.array(z.string()),
          // Activities that were added or changed.
          updated: z.number(),
        }),
      ),
      // Where the boats are now. Open to everyone, as the results are, unless
      // the club keeps its live maps to its members; then others are told the
      // race isn't tracked. Ends when tracking does.
      live: oc
        .input(z.object({ raceId: z.string() }))
        .output(eventIterator(LiveRaceMessageSchema)),
      // How each boat's tracker is doing, for whoever runs the race.
      trackers: oc.input(z.object({ raceId: z.string() })).output(
        z.object({
          status: Trackable.TEventSchema.shape.status.nullable(),
          // Seconds between reports.
          positionRate: z.number(),
          boats: z.array(
            z.object({
              resultId: z.string(),
              // Milliseconds since anything came from it; null if never.
              heardAgo: z.number().nullable(),
              battery: z.number().nullable(),
            }),
          ),
        }),
      ),
      // Before the start: turns on the GPS of the boats' and moveable buoys'
      // trackers. They go back to sleep after 30 minutes if the race doesn't
      // start. The boats' answers show in `trackers`, about one a second.
      wakeTrackers: oc
        .input(z.object({ raceId: z.string() }))
        .output(z.object({ asked: z.number(), gateways: z.number() })),
    },
    device: {
      // orgId is the SailViz club.
      list: oc
        .input(
          z.object({
            orgId: z.string(),
            // Buoys' own trackers are left out, unless choosing one for a buoy.
            withBuoys: z.boolean().optional(),
          }),
        )
        .output(z.array(Trackable.DeviceSchema.pick({ id: true, name: true }))),
    },
  },
} as const;
