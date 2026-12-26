// =====================================================================
// decors/00-riviere-actuelle.glsl - LE DECOR D'AUJOURD'HUI, mot pour mot.
//
// C'est la scene actuelle de l'app, sortie du shader par
// decors/outils/extraire-reference.js : les villages, le ciel, la terre,
// l'eau, la pluie, l'arc-en-ciel et les lucioles. Rien n'a ete change,
// c'est la reference : les dix autres decors s'en inspirent, et
// decors/outils/verifier-reference.js verifie que ce fichier, reassemble,
// redonne exactement l'image du shader de l'app.
//
// Les trois fonctions du contrat : decorSky, decorWater, decorOver.
// =====================================================================

    // The village on a band.
    //
    // Every building is drawn in its own frame: across runs from -0.5
    // to 0.5 (the whole width of the building) and up runs from 0 (the
    // ground it stands on) to 1 (its own height). The frame is the
    // same size in both directions - one unit across is one unit up -
    // so a cottage keeps its proportions and a mill's sails stay
    // round, whatever the shape of the screen.
    //
    // Every shape is a body that goes down as far as the ground allows
    // (a wall keeps going below the building's own base) and a roof on
    // top of it. That is what lets the ground cut the building off
    // along the crest: the ground decides where the bottom of the
    // building is, so the building follows the slope instead of
    // balancing on a peak or floating over a dip.
    //
    // One colour for the whole building - walls and roof alike - and
    // the colour of the slope it stands on: a village is part of the
    // hill it is on, not a sticker on it.

    // One hamlet every VILLAGE_FREQ of the band's own scroll space.
    #define VILLAGE_FREQ 3.2
    // How many of those slots carry a village at all: the rest are open
    // ground, and a village with gaps in it is a village.
    #define VILLAGE_DENSITY 0.55
    // How many of the near slopes' hamlets carry a mill: they are the
    // ones big enough to be read, so they get most of them. The far
    // slopes keep the old share - their mills are too small to see.
    #define VILLAGE_MILL_SHARE 0.70
    // How many slots one district covers: the stretch of slope that is
    // inhabited at all, or not at all.
    //
    // Without it, every slot is a coin toss and the shore is sprinkled
    // with hamlets forever - you are always passing a village, and it
    // never means anything. A district says that a slope is lived on
    // for a while, and then is empty country for a while, and the rower
    // sees both: the village is an event, not a texture.
    #define VILLAGE_DISTRICT 3.0
    // The softness of an edge, in frame units: a roof line is a line,
    // not a staircase.
    #define VILLAGE_SOFT 0.035

    // A cottage: a wall, and a roof over it that overhangs the wall.
    // The eave is the whole difference between a house and a shed -
    // without it, a roof on a box is only a slope.
    //
    // The wall goes up past the roof's own foot, and the roof sits on
    // top of the wall: the two shapes overlap, so the line where they
    // meet is covered by one of them and never shows as a gap.
    //
    // It comes in three sizes. At this distance the roof's pitch and
    // the width of the wall are the only things an eye can read, so
    // they are what varies: the same house, built a little wider or a
    // little taller, is not the same house.
    float villageHouse(vec2 p, float variant) {
        float wallHW = mix(0.32, 0.42, variant);
        float wallH = mix(0.44, 0.54, variant);
        float eaveHW = wallHW + 0.12;
        float apex = wallH + mix(0.30, 0.44, variant);
        float wall = softEdge(wallHW - abs(p.x), VILLAGE_SOFT) *
                     softEdge(wallH + 0.06 - p.y, VILLAGE_SOFT);
        float roofHW = eaveHW * (apex - p.y) / (apex - wallH);
        float roof = softEdge(roofHW - abs(p.x), VILLAGE_SOFT) *
                     softEdge(p.y - wallH, VILLAGE_SOFT) *
                     softEdge(apex - p.y, VILLAGE_SOFT);
        return max(wall, roof);
    }

    // A barn: long and low, under a shallow gable. A cottage is steep
    // and narrow; a barn is the same roof, flatter and twice as wide.
    // Two roofs are not the same roof, and a village needs both.
    float villageBarn(vec2 p) {
        float wallHW = 0.46;
        float wallH = 0.26;
        float eaveHW = 0.50;
        float apex = 0.50;
        float wall = softEdge(wallHW - abs(p.x), VILLAGE_SOFT) *
                     softEdge(wallH + 0.06 - p.y, VILLAGE_SOFT);
        float roofHW = eaveHW * (apex - p.y) / (apex - wallH);
        float roof = softEdge(roofHW - abs(p.x), VILLAGE_SOFT) *
                     softEdge(p.y - wallH, VILLAGE_SOFT) *
                     softEdge(apex - p.y, VILLAGE_SOFT);
        return max(wall, roof);
    }

    // A haystack: a dome, round at the foot. At this size it reads as
    // one round mark where a house reads as two straight ones - that is
    // the whole difference, and it is enough to tell a farm from a
    // village.
    float villageHaystack(vec2 p) {
        float r = 0.40;
        float h = 0.46;
        float k = clamp(p.y / h, 0.0, 1.0);
        float hw = r * sqrt(max(0.0, 1.0 - k * k));
        return softEdge(hw - abs(p.x), VILLAGE_SOFT) *
               softEdge(h - p.y, VILLAGE_SOFT);
    }

    // A shed: one slope, not two. The roof leans one way only, so its
    // ridge is a line and not a point - the cheapest roof there is, and
    // the one that reads as another building from across the water.
    float villageShed(vec2 p) {
        float wallHW = 0.32;
        float wallH = 0.28;
        float eaveHW = 0.38;
        float apex = 0.50;
        float wall = softEdge(wallHW - abs(p.x), VILLAGE_SOFT) *
                     softEdge(wallH + 0.06 - p.y, VILLAGE_SOFT);
        // The high side of the roof is one end of the shed.
        float t = clamp((p.x + wallHW) / (2.0 * wallHW), 0.0, 1.0);
        float roofY = mix(apex, wallH, t);
        float roof = softEdge(eaveHW - abs(p.x), VILLAGE_SOFT) *
                     softEdge(p.y - wallH, VILLAGE_SOFT) *
                     softEdge(roofY - p.y, VILLAGE_SOFT);
        return max(wall, roof);
    }

    // A mill: a tapered tower, and four sails turning on the real clock.
    // The tower is tall on purpose: a mill whose tower is hidden behind
    // the hill in front of it is a cross with a stick under it, and not
    // a mill.
    float villageWindmill(vec2 p, float ang) {
        float towerTop = 0.78;
        float towerHW = mix(0.32, 0.16, clamp(p.y / 0.72, 0.0, 1.0));
        float tower = softEdge(towerHW - abs(p.x), VILLAGE_SOFT) *
                      softEdge(towerTop - p.y, VILLAGE_SOFT);
        float cap = softEdge(0.19 - abs(p.x), VILLAGE_SOFT) *
                    softEdge(p.y - 0.72, VILLAGE_SOFT) *
                    softEdge(0.84 - p.y, VILLAGE_SOFT);
        // The sails, in the frame that turns with them: two arms at
        // right angles make four sails, and a sail is a long thin
        // uniform arm - a mill whose sails are thinner than the screen
        // can resolve is a mill with no sails at all.
        vec2 q = p - vec2(0.0, 0.76);
        float c = cos(ang), s = sin(ang);
        vec2 r = vec2(c * q.x + s * q.y, -s * q.x + c * q.y);
        float arm = 0.065;
        float len = 0.50;
        float sailA = softEdge(arm - abs(r.y), 0.02) * softEdge(len - abs(r.x), 0.02);
        float sailB = softEdge(arm - abs(r.x), 0.02) * softEdge(len - abs(r.y), 0.02);
        return max(max(tower, cap), max(sailA, sailB));
    }

    // A church: a nave under a roof, and a tower under a spire.
    float villageChurch(vec2 p, float side) {
        float naveHW = 0.34;
        float naveWall = 0.34;
        float apex = 0.72;
        float nave = softEdge(naveHW - abs(p.x), VILLAGE_SOFT) *
                     softEdge(naveWall + 0.05 - p.y, VILLAGE_SOFT);
        float roofHW = 0.46 * (apex - p.y) / (apex - naveWall);
        float roof = softEdge(roofHW - abs(p.x), VILLAGE_SOFT) *
                     softEdge(p.y - naveWall, VILLAGE_SOFT) *
                     softEdge(apex - p.y, VILLAGE_SOFT);
        vec2 t = p - vec2(side * 0.42, 0.0);
        float tower = softEdge(0.15 - abs(t.x), VILLAGE_SOFT) *
                      softEdge(0.70 - t.y, VILLAGE_SOFT);
        float spireHW = 0.15 * (0.96 - t.y) / 0.30;
        float spire = softEdge(spireHW - abs(t.x), VILLAGE_SOFT) *
                      softEdge(t.y - 0.64, VILLAGE_SOFT) *
                      softEdge(0.96 - t.y, VILLAGE_SOFT);
        return max(max(nave, roof), max(tower, spire));
    }

    // A tower: a tapered shaft under an onion dome.
    float villageTower(vec2 p) {
        float shaftTop = 0.62;
        float shaftHW = mix(0.28, 0.16, clamp(p.y / shaftTop, 0.0, 1.0));
        float shaft = softEdge(shaftHW - abs(p.x), VILLAGE_SOFT) *
                      softEdge(shaftTop - p.y, VILLAGE_SOFT);
        vec2 d = vec2(p.x / 0.28, (p.y - 0.72) / 0.15);
        float dome = softEdge(1.0 - dot(d, d), VILLAGE_SOFT) *
                     softEdge(p.y - 0.58, VILLAGE_SOFT);
        return max(shaft, dome);
    }

    // The village of one band: how much of a building covers this pixel.
    //
    // The hamlet of a slot is a few buildings, shoulder to shoulder, and
    // the slot is one band's own scroll space - so a village scrolls at
    // the pace of the slope it stands on, and a village on a far slope
    // passes more slowly than one on a near slope.
    //
    // `density` is the band's own share of inhabited country: how much
    // of its length carries a village at all.
    float villageAt(Band b, float scrolled, float px, float py, float crestY,
                    float scale, float density, float windAngle, float aspect) {
        // The band can only carry buildings between its highest and its
        // lowest crest: everything else is sky or plain hillside.
        float high = b.baseY + 1.35 * b.amp * b.agitation;
        float low = b.baseY - 1.35 * b.amp * b.agitation;
        if (py > high + 0.075) return 0.0;
        if (py < low) return 0.0;

        float slot = scrolled * VILLAGE_FREQ;
        // Each band has its own village: the salt keeps one band's
        // hamlets from standing exactly where the band behind it
        // stands its own, which would stack the two into a tower. The
        // salt goes into the hashes only - where a hamlet stands on
        // the band is the band's own arithmetic.
        float bandSalt = floor(b.baseY * 997.0);
        float slotIdx = floor(slot);
        float slotId = slotIdx + bandSalt;
        // The district comes first: this stretch of the slope is lived
        // on, or it is empty country. A district covers several slots,
        // so the answer lasts long enough to be seen - and to be missed
        // when it is over.
        float district = floor(slot / VILLAGE_DISTRICT);
        float districtId = district + bandSalt * 17.0;
        if (hash(vec2(districtId, 1201.0)) > density) return 0.0;
        // And the slot has the last word: inside a district, not every
        // place is built on. A village with gaps in it is a village.
        if (hash(vec2(slotId, 501.0)) > VILLAGE_DENSITY) return 0.0;

        // How many buildings, and what kind of place this is.
        //
        // The landmark of a hamlet is rare: one in five has a church, one in
        // sixteen a tower, and the near slopes carry a mill in most of
        // them. The rest are houses, barns and
        // haystacks - the furniture of a slope. (The old roll made every
        // building its own lottery, and a hamlet of two came out with a church
        // in it half the time. The mill was one in thirteen for a while, and a
        // rower rowing past villages that are events went whole sessions without
        // seeing one turn: it is the thing the shore is looked at for.)
        float size = hash(vec2(slotId, 91.0));
        float n = 1.0 + step(0.22, size) + step(0.52, size) + step(0.86, size);
        float character = hash(vec2(slotId, 3300.0));
        // A mill is the thing the shore is looked at for: the near
        // slopes carry most of them (they are big enough to be read),
        // the far ones keep the old share - their mills are too small.
        float millFrom = scale > 0.85 ? (0.80 - VILLAGE_MILL_SHARE) : 0.47;
        float towerFrom = scale > 0.85 ? max(0.19, millFrom - 0.06) : 0.41;
        float landmark = -1.0;
        if (character > 0.80) landmark = 2.0;        // a church
        else if (character > millFrom) landmark = 1.0;   // a mill
        else if (character > towerFrom) landmark = 3.0;   // a tower
        // Which of the buildings is the landmark.
        float landmarkSlot = floor(hash(vec2(slotId, 5500.0)) * n);
        // How close together they stand: a hamlet is a gathering, but a
        // farm is a scatter - one building a little apart from the rest.
        float spread = mix(0.30, 0.52, hash(vec2(slotId, 4400.0)));
        float cover = 0.0;
        for (int i = 0; i < 4; i++) {
            float fi = float(i);
            if (fi >= n) break;
            float salt = fi * 31.0 + 7.0;
            // Where along the slot this building stands: shoulder to
            // shoulder, not scattered - a hamlet is a gathering.
            float off = (fi - (n - 1.0) * 0.5) * spread +
                        (hash(vec2(slotId, 200.0 + salt)) - 0.5) * 0.08;
            float bx = (slotIdx + 0.5 + off) / VILLAGE_FREQ;
            // Which building it is.
            float roll = hash(vec2(slotId, 777.0 + salt));
            float kind = fi == landmarkSlot ? landmark : -1.0;
            if (kind < 0.0) {
                // The furniture: mostly houses, sometimes a barn, a
                // haystack, a shed.
                kind = roll < 0.60 ? 0.0 :
                       (roll < 0.82 ? 4.0 :
                       (roll < 0.93 ? 5.0 : 6.0));
            }
            float bw = kind < 0.5 ? 0.026 :
                       (kind < 1.5 ? 0.030 : (kind < 2.5 ? 0.032 :
                       (kind < 3.5 ? 0.020 : (kind < 4.5 ? 0.038 :
                       (kind < 5.5 ? 0.018 : 0.022)))));
            bw *= scale * (0.75 + 0.50 * hash(vec2(slotId, 913.0 + salt)));
            float lx = (scrolled - bx) / bw;
            if (abs(lx) > 0.85) continue;
            // The ground this building stands on, read at its own x.
            float base = bandCrest(b, bx);
            vec2 p = vec2(lx, (py - base) / (bw * aspect));
            float solid = 0.0;
            if (kind < 0.5) {
                solid = villageHouse(p, hash(vec2(slotId, 6100.0 + salt)));
            } else if (kind < 1.5) {
                solid = villageWindmill(p, windAngle +
                              hash(vec2(slotId, 37.0 + salt)) * TAU);
            } else if (kind < 2.5) {
                solid = villageChurch(p,
                              hash(vec2(slotId, 201.0 + salt)) > 0.5 ? 1.0 : -1.0);
            } else if (kind < 3.5) {
                solid = villageTower(p);
            } else if (kind < 4.5) {
                solid = villageBarn(p);
            } else if (kind < 5.5) {
                solid = villageHaystack(p);
            } else {
                solid = villageShed(p);
            }
            if (solid <= 0.0) continue;
            // The ground cuts the building: none of it shows below the
            // crest of the band at this very pixel. The building's own
            // wall goes on down below its base, so the slope - not the
            // building - decides where the bottom of it is.
            if (py < crestY) continue;
            cover = max(cover, solid);
        }
        return cover;
    }


    // ============ LE CIEL ET LA TERRE ============
    vec3 decorSky(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      vec3 col;
        float sy = (y - horizon) / (1.0 - horizon);

        float dayCycle = fract(u_time / 300.0);

        vec3 skyTopDawn = vec3(0.62, 0.40, 0.62);
        vec3 skyMidDawn = vec3(1.00, 0.60, 0.45);
        vec3 skyBotDawn = vec3(1.00, 0.78, 0.50);

        vec3 skyTopDay = vec3(0.38, 0.58, 0.88);
        vec3 skyMidDay = vec3(0.78, 0.85, 0.92);
        vec3 skyBotDay = vec3(0.98, 0.88, 0.75);

        vec3 skyTopDusk = vec3(0.50, 0.22, 0.50);
        vec3 skyMidDusk = vec3(1.00, 0.38, 0.28);
        vec3 skyBotDusk = vec3(1.00, 0.65, 0.32);

        vec3 skyTopNight = vec3(0.08, 0.06, 0.22);
        vec3 skyMidNight = vec3(0.18, 0.10, 0.30);
        vec3 skyBotNight = vec3(0.30, 0.18, 0.38);

        vec3 skyTop, skyMid, skyBottom;
        if (dayCycle < 0.25) {
          float t = dayCycle / 0.25;
          skyTop    = mix(skyTopDawn, skyTopDay, t);
          skyMid    = mix(skyMidDawn, skyMidDay, t);
          skyBottom = mix(skyBotDawn, skyBotDay, t);
        } else if (dayCycle < 0.5) {
          float t = (dayCycle - 0.25) / 0.25;
          skyTop    = mix(skyTopDay, skyTopDusk, t);
          skyMid    = mix(skyMidDay, skyMidDusk, t);
          skyBottom = mix(skyBotDay, skyBotDusk, t);
        } else if (dayCycle < 0.90) {
          // night proper from 0.70 to 0.90
          float t = min((dayCycle - 0.5) / 0.20, 1.0);
          skyTop    = mix(skyTopDusk, skyTopNight, t);
          skyMid    = mix(skyMidDusk, skyMidNight, t);
          skyBottom = mix(skyBotDusk, skyBotNight, t);
        } else {
          float t = (dayCycle - 0.90) / 0.10;
          skyTop    = mix(skyTopNight, skyTopDawn, t);
          skyMid    = mix(skyMidNight, skyMidDawn, t);
          skyBottom = mix(skyBotNight, skyBotDawn, t);
        }

        vec3 sky = mix(skyBottom, skyMid, smoothstep(0.0, 0.45, sy));
        sky = mix(sky, skyTop, smoothstep(0.45, 1.0, sy));
        col = sky;

        float sunHeight = sin(dayCycle * 6.2831853 - 1.57);
        bool isDay = sunHeight > -0.3;
        float sunY = horizon + 0.05 + max(sunHeight, -0.3) * 0.40;
        float sunX = 0.30 + dayCycle * 0.6;
        sunX = mod(sunX, 1.0);
        vec2 sunPos = vec2(sunX, sunY);
        float sunD = distance(P, sunPos);
        vec3 sunCol;
        float sunIntensity;
        if (isDay) {
          float warmth = 1.0 - abs(sunHeight - 0.5) * 0.8;
          sunCol = mix(vec3(1.0, 0.65, 0.40), vec3(1.0, 0.95, 0.82), 1.0 - warmth);
          sunIntensity = 1.0;
        } else {
          sunCol = vec3(0.85, 0.88, 0.95);
          sunIntensity = 0.7;
        }
        float sunDisk = smoothstep(0.075, 0.060, sunD);
        float sunGlow = smoothstep(0.40, 0.0, sunD) * 0.40 * sunIntensity;
        col += sunCol * sunGlow * 0.8;
        col = mix(col, sunCol, sunDisk * sunIntensity);

        float nightFactor = smoothstep(0.55, 0.75, dayCycle) *
                           (1.0 - smoothstep(0.95, 1.0, dayCycle));
        if (nightFactor > 0.0) {
          float stars = starField(P, dayCycle) * smoothstep(0.0, 0.6, sy);
          col += vec3(1.0, 1.0, 0.95) * stars * nightFactor * 0.8;
        }

        float moonT = moonTime(dayCycle);
        if (moonT > 0.0 && moonT < 1.0) {
          vec2 mp = moonPos(moonT);
          float md = distance(P, mp);
          float mr = 0.032;
          // A different phase each night: a shadow disc slid more or less
          // far across, from a crescent to a full moon
          float mOff = mr * mix(0.7, 2.2, hash(vec2(u_day, 83.0))) *
                       (hash(vec2(u_day, 89.0)) > 0.5 ? 1.0 : -1.0);
          float lit = smoothstep(mr, mr - 0.003, md) *
                      smoothstep(mr - 0.003, mr, distance(P, mp + vec2(mOff, 0.008)));
          col += vec3(0.70, 0.78, 1.00) * smoothstep(0.20, 0.0, md) * 0.10;
          col = mix(col, vec3(0.96, 0.95, 0.88), lit);
        }

        // The clouds belong to the same backdrop as the hills, and they
        // keep the same pace they always had relative to them: a fifth
        // of the water's, twenty times slower than the near shore used
        // to be against it. They drift, they do not race.
        float cloudScroll = flow * 0.050;
        float cloudN = fbm(vec2((u - cloudScroll) * 2.5, sy * 3.0 + 5.0));
        float cloudMask = smoothstep(0.50, 0.78, cloudN) * smoothstep(0.0, 0.5, sy);
        vec3 cloudColor = mix(vec3(1.0, 0.88, 0.78), vec3(0.30, 0.32, 0.45),
                             smoothstep(0.55, 0.75, dayCycle) * (1.0 - smoothstep(0.95, 1.0, dayCycle)));
        col = mix(col, cloudColor, cloudMask * 0.55);

        float auroraK = auroraAmount(dayCycle);
        if (auroraK > 0.01) {
          col += aurora(P.x, y - horizon, dayCycle) * auroraK * 0.42;
        }

        // Shooting star: at most one a night, on about two nights in three,
        // lasting a bit over a second
        float ssT = (dayCycle - (0.75 + 0.15 * hash(vec2(u_day, 41.0)))) / 0.004;
        if (ssT > 0.0 && ssT < 1.0 && hash(vec2(u_day, 43.0)) > 0.35) {
          float ssSide = hash(vec2(u_day, 53.0)) > 0.5 ? 1.0 : -1.0;
          vec2 ssDir = normalize(vec2(ssSide, -0.45));
          vec2 ssHead = vec2(0.5 + (hash(vec2(u_day, 47.0)) - 0.5) * aspect * 0.6 - ssSide * 0.12,
                             horizon + 0.44) + ssDir * ssT * 0.28;
          float ssLife = sin(ssT * 3.14159265);
          vec2 ssTail = ssHead - ssDir * (0.01 + 0.09 * ssLife);
          vec2 ssPa = P - ssTail, ssBa = ssHead - ssTail;
          float ssH = clamp(dot(ssPa, ssBa) / dot(ssBa, ssBa), 0.0, 1.0);
          float ssD = length(ssPa - ssBa * ssH);
          col += vec3(1.0, 0.97, 0.90) * smoothstep(0.0035, 0.0, ssD) * ssH * ssH * ssLife;
        }

        // A flock of birds crossing the morning sky, about one day in two
        float birdT = (dayCycle - (0.06 + 0.20 * hash(vec2(u_day, 71.0)))) / 0.06;
        if (birdT > 0.0 && birdT < 1.0 && hash(vec2(u_day, 73.0)) > 0.5) {
          vec2 flock = vec2(0.5 + (birdT - 0.5) * (aspect + 0.4),
                            horizon + 0.33 + 0.02 * sin(birdT * 9.0));
          float birdMask = 0.0;
          for (int bi = 0; bi < 5; bi++) {
            float fi = float(bi);
            float rank = floor((fi + 1.0) / 2.0);
            float side = mod(fi, 2.0) < 0.5 ? 1.0 : -1.0;
            vec2 bp = flock + vec2(-0.022 * rank, 0.012 * rank * side);
            float flap = sin(TAU * (u_time / 300.0 * 600.0 + fi * 0.21));
            float wingY = 0.002 + 0.004 * flap;
            float bd = min(sdSegment(P, bp, bp + vec2(-0.008, wingY)),
                           sdSegment(P, bp, bp + vec2( 0.008, wingY)));
            birdMask = max(birdMask, smoothstep(0.0018, 0.0008, bd));
          }
          col = mix(col, vec3(0.16, 0.12, 0.22), birdMask * 0.8);
        }

        float darknessFactor = smoothstep(0.55, 0.75, dayCycle) *
                              (1.0 - smoothstep(0.95, 1.0, dayCycle));
        // The sweep of light that crosses the world when the land (or
        // the livery) changes. It is the one moment the game announces
        // itself, and it says it with light, not with words.
        float sweepX = (u_livery - 0.5) * 3.0;
        float worldSweep = exp(-pow((u - sweepX) * 4.5, 2.0)) * step(0.001, u_livery);

        // The ridge answers the chain: the hills breathe more when the
        // rower is holding above their own pace. The land is not a
        // backdrop that waits - it is part of the answer.
        float agitation = 1.0 + u_chain * 0.7;

        // The colours of the land come from the biome (costume.js): two
        // ends of a range, and the eight bands between them. DEPTH is
        // the distance, not the index - the layers get closer together
        // as they come forward, which is what makes the distance read.
        //
        // SPD is that distance turned into speed, and it is the whole
        // point of the eight bands: the far mountains crawl, each nearer
        // band a little faster. The water the boat actually sits on
        // slides at one flow unit - the wave field is sampled four
        // times per unit, but the pattern itself moves at flow - so it
        // runs twenty-five times faster than the closest band and a
        // hundred times faster than the farthest.
        //
        // That ratio is the thing. The land is not judged on its own
        // speed but against the water in front of it: a backdrop that
        // hurries reads as a wall running past, and the discrete shapes
        // on it - the pines, the houses, the mills - read faster still,
        // because a shape crossing the screen is noticed where a smooth
        // wave field is not. Ten times too fast against the water was
        // still too fast, so every SPD below is a tenth of what the app
        // used to run (0.10 -> 0.010 for the far range, 0.40 -> 0.040
        // for the near shore). The water keeps its own pace, but a
        // slower one than the app had: the flow coefficient in
        // rowing_display.js is 0.10 now, so the lake surface crosses a
        // tenth of the screen in a second - the rower's own boat, and
        // a speed an eye can read as water. The land is now a quarter
        // of the water's speed where it used to be two fifths, and the
        // whole scene moves at a pace you can watch.
        //
        // The wind turns the mills: a whole number of turns every time
        // the clock wraps (u_time wraps every 300 s), so the sails turn
        // and never jump.
        float windAngle = (u_time / 300.0) * TAU * 30.0;

        // VILL is the village this band carries: 0 for a band with no
        // village, and otherwise how big the buildings on it are (a far
        // slope's village is smaller than a near one's). The village is
        // painted with the band it stands on, in the band's own colour,
        // and the bands painted after it hide it when they come up in
        // front - which is how a village behind a hill is hidden.
        //
        // VILLD is the band's own share of inhabited country: how much
        // of its length carries a village at all, the rest being empty
        // slope. Each slope has its own - a shore where everything is
        // built on is not a shore, and two slopes that are always in
        // step are one slope, not two.
        #define LAYER(BASE, AMP, FREQ, PHASE, DEPTH, SPD, VILL, VILLD) \
        { \
          Band band; \
          band.baseY = horizon + BASE; \
          band.amp = AMP; \
          band.freq = FREQ; \
          band.phase = PHASE; \
          band.sharp = u_sharp; \
          band.agitation = agitation; \
          band.spd = SPD; \
          float scrolled = u - flow * SPD; \
          float lineY = bandCrest(band, scrolled); \
          vec3 topC = DEPTH > 0.99 ? u_tree : mix(u_ridgeFar, u_ridgeNear, DEPTH); \
          if (y < lineY) { \
            float t = clamp((lineY - y) / (lineY - horizon + 0.001), 0.0, 1.0); \
            vec3 botC = topC * 0.82; \
            vec3 layerCol = mix(topC, botC, t); \
            layerCol = mix(layerCol, layerCol * vec3(0.25, 0.25, 0.40), darknessFactor); \
            layerCol += vec3(1.0, 0.95, 0.85) * worldSweep * 0.20; \
            col = mix(col, layerCol, 1.0); \
          } \
          if (VILL > 0.0) { \
            float vcover = villageAt(band, scrolled, u, y, lineY, VILL, VILLD, windAngle, aspect); \
            if (vcover > 0.002) { \
              vec3 villageCol = topC + vec3(1.0, 0.95, 0.85) * worldSweep * 0.20; \
              villageCol = mix(villageCol, villageCol * vec3(0.25, 0.25, 0.40), darknessFactor); \
              col = mix(col, villageCol, vcover); \
            } \
          } \
        }
        // The last number of each line is the slope's own share of
        // inhabited country. The three far ranges carry no village at
        // all; of the four that come down to the water, each has its
        // own habit - and the nearest one, the biggest, is the one that
        // is oftenest empty.
        LAYER(0.18, 0.020, 18.0, 0.0,  0.00, 0.010, 0.00, 0.00)
        LAYER(0.15, 0.018, 22.0, 1.5,  0.20, 0.014, 0.00, 0.00)
        LAYER(0.12, 0.016, 26.0, 3.0,  0.37, 0.018, 0.00, 0.00)
        LAYER(0.09, 0.014, 28.0, 0.5,  0.51, 0.022, 0.70, 0.20)
        LAYER(0.07, 0.012, 32.0, 2.5,  0.63, 0.026, 0.80, 0.28)
        LAYER(0.05, 0.010, 36.0, 1.0,  0.76, 0.030, 0.90, 0.24)
        LAYER(0.03, 0.008, 40.0, 4.0,  0.90, 0.034, 1.00, 0.32)
        LAYER(0.01, 0.007, 44.0, 2.0,  1.00, 0.040, 0.00, 0.00)

        // The trees on the near shore (the same line as the last LAYER),
        // in scattered groves.
        {
          // The near shore's own pace (the last LAYER's SPD), not the
          // water's: the trees stand on the closest land, so they slide
          // by with the hill they stand on - a tenth of the water's
          // pace, like every other piece of the mountain.
          float sc = u - flow * 0.040;
          float baseY = horizon + 0.01;
          // The same ridge as the nearest band, and the same agitation:
          // the trees must not detach from the hill they stand on. And
          // the same profile: a sharp peak takes its pines with it.
          float ridge = baseY + (peakProfile(sc * 44.0 + 2.0, u_sharp) +
                        (noise(vec2(sc * 8.0, baseY * 5.0)) * 0.5 - 0.25)) * 0.007 * agitation;
          // Individual trees are the only discrete (non-wavy) shapes
          // scrolling past, so they read as much faster than a hill band
          // moving at the same speed - a lower density (fewer, wider
          // trees) keeps them attached to the ridge while cutting how
          // often a new one flashes by.
          //
          // The forest is not a rank of posts, either. A slow warp
          // bunches the trees and spreads them out, and each tree takes
          // its own place on the ridge - not the middle of its own
          // stretch, so the row is not a comb.
          float tx = sc * 24.0 + (noise(vec2(sc * 2.5, 51.0)) - 0.5) * 1.7;
          float slot = floor(tx);
          float th = hash(vec2(slot, 77.0));
          float grove = smoothstep(0.45, 0.65, noise(vec2(sc * 5.0, 31.0)));
          // How much of the ridge is planted is part of the place: a
          // clearing is thinner than a forest.
          float treeH = 0.0;
          if (th >= u_treeDensity) {
            float centre = 0.5 + (hash(vec2(slot, 137.0)) - 0.5) * 0.85;
            float dx = abs(tx - (slot + centre));
            // A conifer, not a pyramid: it ends in a point, its sides
            // are hollow, and it is far narrower than it is tall.
            //
            // The width needs care. The trees are counted along the
            // screen's own width, but their height is counted in the
            // scene's units - and the screen is wider than it is high.
            // Without the change of units, every tree came out as wide
            // as its slot (a fifth of the screen) and only a few pixels
            // high: a squat pyramid, not a tree.
            float h = (0.013 + 0.019 * hash(vec2(slot, 913.0))) * grove;
            float kind = hash(vec2(slot, 307.0));
            float wide;      // the width, as a share of the height
            float hollow;     // how much the sides curve in
            if (kind < 0.54) {
              // A spruce: narrow, its sides hollow.
              wide = 0.58; hollow = 1.45;
            } else if (kind < 0.76) {
              // An old fir: broader at the foot, and fuller.
              wide = 0.78; hollow = 1.15;
            } else if (kind < 0.90) {
              // A young tree: low and dense.
              h *= 0.60; wide = 0.90; hollow = 1.10;
            } else {
              // A snag: a bare dead trunk, thin and straight.
              h *= 1.20; wide = 0.16; hollow = 2.20;
            }
            float halfW = (0.5 * wide * h / aspect) * 24.0;
            float k = dx / max(halfW, 0.0001);
            treeH = h * pow(max(0.0, 1.0 - k), hollow);
          }
          float treeTop = ridge + treeH;
          if (y >= ridge - 0.001 && y < treeTop) {
            vec3 pine = u_tree;
            pine += vec3(1.0, 0.95, 0.85) * worldSweep * 0.28;
            col = mix(pine, pine * vec3(0.25, 0.25, 0.40), darknessFactor);
          }
        }
      return col;
    }

    // ============ L'EAU ============
    vec3 decorWater(vec2 P, float u, float y, float horizon, float flow, float aspect) {
      vec3 col;
        float yw = y / horizon;
        float depth = 1.0 - yw;
        float yScale = mix(2.5, 12.0, smoothstep(0.0, 1.0, yw));
        vec2 q = vec2((u - flow) * 4.0, yw * yScale);
        float n1 = fbm(q);
        float n2 = fbm(q * 2.1 + vec2(flow * 1.3, 0.0));
        float waves = n1 * 0.6 + n2 * 0.4;
        float dayCycleW = fract(u_time / 300.0);
        float darknessW = smoothstep(0.55, 0.75, dayCycleW) *
                         (1.0 - smoothstep(0.95, 1.0, dayCycleW));
        vec3 farColDay = vec3(0.92, 0.65, 0.58);
        vec3 midColDay = vec3(0.55, 0.40, 0.55);
        vec3 nearColDay = vec3(0.22, 0.18, 0.36);
        vec3 farColNight = vec3(0.18, 0.20, 0.38);
        vec3 midColNight = vec3(0.10, 0.12, 0.25);
        vec3 nearColNight = vec3(0.04, 0.05, 0.14);
        vec3 farCol  = mix(farColDay,  farColNight, darknessW);
        vec3 midCol  = mix(midColDay,  midColNight, darknessW);
        vec3 nearCol = mix(nearColDay, nearColNight, darknessW);
        vec3 base = mix(nearCol, midCol, smoothstep(0.0, 0.6, yw));
        base = mix(base, farCol, smoothstep(0.7, 1.0, yw));
        float crest = pow(waves, mix(1.5, 3.5, depth));
        col = base + vec3(0.30, 0.22, 0.18) * crest * mix(0.3, 1.0, depth) * (1.0 - darknessW * 0.6);
        // The glints are on the water, so they go with it: at the pace of the waves
        // they sit on (q above is (u - flow)). They used to run four times faster
        // than that, and the reflections streamed across a lake that was hardly
        // moving - which is the thing that made the water not credible.
        vec2 glintG = vec2((u - flow) * 80.0, yw * 60.0);
        vec2 glintF = fract(glintG) - 0.5;
        float glintH = hash(floor(glintG) + 5.0);
        vec2 glintPos = (vec2(fract(glintH * 31.0), fract(glintH * 57.0)) - 0.5) * 0.6;
        float glintTw = 0.5 + 0.5 * sin(TAU * (u_time / 300.0 * (150.0 + floor(glintH * 150.0)) + glintH * 9.0));
        float sparkle = smoothstep(0.20, 0.02, length((glintF - glintPos) * vec2(1.0, 2.4))) *
                        step(0.86, glintH) * glintTw * depth;
        vec3 sparkleCol = mix(vec3(1.0, 0.85, 0.65), vec3(0.85, 0.90, 1.0), darknessW);        col += sparkleCol * sparkle * 0.7;
        float band = exp(-pow((yw - 0.50) * 4.0, 2.0));
        vec3 reflectCol = mix(vec3(1.0, 0.75, 0.55), vec3(0.6, 0.65, 0.85), darknessW);
        col += reflectCol * band * crest * 0.50;
        float haze = smoothstep(0.75, 1.0, yw);
        vec3 hazeCol = mix(vec3(0.95, 0.78, 0.70), vec3(0.20, 0.22, 0.36), darknessW);
        col = mix(col, hazeCol, haze * 0.6);

        // Faint aurora reflection, broken up by the waves
        float auroraW = auroraAmount(dayCycleW);
        if (auroraW > 0.01) {
          col += aurora(P.x + (waves - 0.5) * 0.05, (horizon - y) * 1.3, dayCycleW) *
                 auroraW * 0.14 * (0.5 + waves);
        }

        float moonTW = moonTime(dayCycleW);
        if (moonTW > 0.0 && moonTW < 1.0) {
          float mVis = smoothstep(0.40, 0.75, sin(moonTW * 3.14159265));   // clear of the hills
          float mW = mix(0.012, 0.07, 1.0 - yw);
          float mShape = smoothstep(mW, mW * 0.2, abs(P.x - moonPos(moonTW).x));
          col = mix(col, vec3(0.85, 0.88, 0.95),
                    mShape * smoothstep(0.0, 0.8, yw) * smoothstep(0.3, 0.7, waves) * 0.30 * mVis);
        }

        // ===== Reflet du soleil/lune dans l'eau =====
        float dayCycleS = fract(u_time / 300.0);
        float sunHeightS = sin(dayCycleS * 6.2831853 - 1.57);
        bool isDayS = sunHeightS > -0.3;
        float sunYS = horizon + 0.05 + max(sunHeightS, -0.3) * 0.40;
        float sunXS = mod(0.30 + dayCycleS * 0.6, 1.0);
        float visibilityFactor = smoothstep(horizon + 0.12, horizon + 0.22, sunYS);
        if (visibilityFactor > 0.01) {
          float distFromSunX = abs(P.x - sunXS);
          float reflectWidth = mix(0.015, 0.12, 1.0 - yw);
          float reflectShape = smoothstep(reflectWidth, reflectWidth * 0.2, distFromSunX);
          float reflectFade = smoothstep(0.0, 0.8, yw);
          float reflectRipple = smoothstep(0.3, 0.7, waves);
          vec3 reflectSunCol;
          float reflectIntensity;
          if (isDayS) {
            float warmth = 1.0 - abs(sunHeightS - 0.5) * 0.8;
            reflectSunCol = mix(vec3(1.0, 0.55, 0.30), vec3(1.0, 0.92, 0.78), 1.0 - warmth);
            reflectIntensity = 0.7;
          } else {
            reflectSunCol = vec3(0.85, 0.88, 0.95);
            reflectIntensity = 0.4;
          }
          float sunReflect = reflectShape * reflectFade * reflectRipple * reflectIntensity * visibilityFactor;
          col = mix(col, reflectSunCol, sunReflect);
        }
      return col;
    }

    // ============ LA METEO, DEVANT LE BATEAU ============
    vec3 decorOver(vec3 col, vec2 P, float u, float y, float horizon, float flow) {
      // A shower late in the morning, most days (75%), lighter or heavier
      // from one day to the next. Was 50%/20%-of-cycle (~10% of time rains,
      // feedback: too rare next to the old guaranteed-every-3-minutes loop)
      // - raised to 75%/24%-of-cycle (~18% of time) to stay occasional
      // without going back to "it always rains".
      float rainPhase = fract(u_time / 300.0);
      float rainIntensity = 0.0;
      if (rainPhase > 0.28 && rainPhase < 0.52 && hash(vec2(u_day, 61.0)) > 0.25) {
        float rt = (rainPhase - 0.28) / 0.24;
        rainIntensity = sin(rt * 3.14159265) * mix(0.45, 1.0, hash(vec2(u_day, 67.0)));
      }

      if (rainIntensity > 0.01) {
        for (int ri = 0; ri < 3; ri++) {
          float rfi = float(ri);
          float rainScroll = mod(u_time * (8.0 + rfi * 4.0), 1024.0);
          float rainDensity = mix(40.0, 80.0, rfi * 0.5);
          vec2 rainUV = vec2(u + y * 0.15, y);
          rainUV.x = rainUV.x * rainDensity + rfi * 17.0;
          rainUV.y = rainUV.y * (rainDensity * 0.4) + rainScroll;
          vec2 cellPos = wrapCoord(rainUV);
          float cellX = floor(cellPos.x);
          float cellY = floor(cellPos.y);
          float h = hash(vec2(cellX, cellY));
          vec2 localR = fract(rainUV) - vec2(0.5, 0.5);
          float dropD = max(abs(localR.x) - 0.05, abs(localR.y) - 0.30);
          float dropMask = smoothstep(0.02, 0.0, dropD) *
                          step(0.7, h) *
                          rainIntensity *
                          mix(0.4, 1.0, rfi / 2.0);
          col = mix(col, vec3(0.85, 0.88, 0.95), dropMask * 0.4);
        }
        col = mix(col, vec3(0.55, 0.58, 0.65), rainIntensity * 0.12);
      }

      float dayCycleR = fract(u_time / 300.0);
      float sunHeightR = sin(dayCycleR * 6.2831853 - 1.57);
      float dayBrightness = smoothstep(-0.1, 0.4, sunHeightR);
      float rainbowFactor = rainIntensity * dayBrightness;

      if (rainbowFactor > 0.05 && y > horizon) {
        float sunXR = mod(0.30 + dayCycleR * 0.6, 1.0);
        vec2 rainbowCenter = vec2(1.0 - sunXR, horizon - 0.15);
        float rainbowR = 0.45;
        float rainbowD = distance(P, rainbowCenter);
        float rainbowBand = abs(rainbowD - rainbowR);
        float rainbowWidth = 0.04;
        if (rainbowBand < rainbowWidth) {
          float bandT = (rainbowD - rainbowR + rainbowWidth) / (2.0 * rainbowWidth);
          vec3 rainbowCol = mix(vec3(0.55, 0.20, 0.70), vec3(0.30, 0.30, 0.85), smoothstep(0.08, 0.25, bandT));
          rainbowCol = mix(rainbowCol, vec3(0.30, 0.75, 0.85), smoothstep(0.25, 0.42, bandT));
          rainbowCol = mix(rainbowCol, vec3(0.40, 0.85, 0.40), smoothstep(0.42, 0.58, bandT));
          rainbowCol = mix(rainbowCol, vec3(0.95, 0.85, 0.35), smoothstep(0.58, 0.75, bandT));
          rainbowCol = mix(rainbowCol, vec3(0.95, 0.45, 0.35), smoothstep(0.75, 0.92, bandT));
          float bandFade = smoothstep(rainbowWidth, rainbowWidth * 0.4, rainbowBand);
          col = mix(col, rainbowCol, bandFade * rainbowFactor * 0.30);
        }
      }

      // Fairy lights: at dusk, for about a minute, on about half the days and
      // more or less thick from one day to the next. They hover low, over
      // the water and the hills, not up in the sky.
      float fireflyK = smoothstep(0.47, 0.53, dayCycleR) * (1.0 - smoothstep(0.64, 0.70, dayCycleR)) *
                       step(0.5, hash(vec2(u_day, 5.0))) * (0.5 + 0.5 * hash(vec2(u_day, 9.0)));
      if (fireflyK > 0.01) {
        float ttF = u_time / 300.0;
        vec3 fairy = motes(vec2(P.x - flow * 0.01, P.y),  8.0, 100.0,  0.0, 0.15, ttF) * 0.90 +
                     motes(vec2(P.x - flow * 0.02, P.y), 14.0,  84.0, 31.0, 0.12, ttF) * 0.60;
        col += fairy * fireflyK * smoothstep(0.80, 0.50, y);
      }
      return col;
    }
