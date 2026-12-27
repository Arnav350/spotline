# Graph Report - spotline  (2026-12-26)

## Corpus Check
- 70 files · ~70,269 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 456 nodes · 1092 edges · 45 communities (17 shown, 28 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 17 edges (avg confidence: 0.78)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `e8d579ff`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- [[_COMMUNITY_Editor Panels & Modals|Editor Panels & Modals]]
- [[_COMMUNITY_AI Formation Generation Logic|AI Formation Generation Logic]]
- [[_COMMUNITY_Dashboard & App Shell|Dashboard & App Shell]]
- [[_COMMUNITY_Project Documentation|Project Documentation]]
- [[_COMMUNITY_types.ts|types.ts]]
- [[_COMMUNITY_3D Stage Canvas|3D Stage Canvas]]
- [[_COMMUNITY_Core Dependencies|Core Dependencies]]
- [[_COMMUNITY_TS Config (App)|TS Config (App)]]
- [[_COMMUNITY_TS Config (Node)|TS Config (Node)]]
- [[_COMMUNITY_useShowStore|useShowStore]]
- [[_COMMUNITY_TS Project References|TS Project References]]
- [[_COMMUNITY_Favicon Icon|Favicon Icon]]
- [[_COMMUNITY_Social Icon Set|Social Icon Set]]
- [[_COMMUNITY_Hero Marketing Image|Hero Marketing Image]]
- [[_COMMUNITY_React Logo Asset|React Logo Asset]]
- [[_COMMUNITY_Vite Logo Asset|Vite Logo Asset]]
- [[_COMMUNITY_FormationMetrics.tsx|FormationMetrics.tsx]]
- [[_COMMUNITY_CLAUDE|CLAUDE.md]]
- [[_COMMUNITY_useAuthStore|useAuthStore]]
- [[_COMMUNITY_3D perspective view with orbit controls|3D perspective view with orbit controls]]
- [[_COMMUNITY_Auto-save to Supabase or localStorage (offline mode)|Auto-save to Supabase or localStorage (offline mode)]]
- [[_COMMUNITY_Configurable stage (dimensions, divisions, subdivisions, unit)|Configurable stage (dimensions, divisions, subdivisions, unit)]]
- [[_COMMUNITY_.env.local (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)|.env.local (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)]]
- [[_COMMUNITY_Multi-formation timeline|Multi-formation timeline]]
- [[_COMMUNITY_Konva.js  react-konva|Konva.js / react-konva]]
- [[_COMMUNITY_MP3 music upload with playbackscrubbingformation sync|MP3 music upload with playback/scrubbing/formation sync]]
- [[_COMMUNITY_Performers (name, color, shape)|Performers (name, color, shape)]]
- [[_COMMUNITY_Props (size, per-formation positioning)|Props (size, per-formation positioning)]]
- [[_COMMUNITY_Quick Start (without Supabase, offline localStorage mode)|Quick Start (without Supabase, offline localStorage mode)]]
- [[_COMMUNITY_Real-time collaboration via Supabase realtime subscriptions|Real-time collaboration via Supabase realtime subscriptions]]
- [[_COMMUNITY_Share shows via URL|Share shows via URL]]
- [[_COMMUNITY_Supabase (backend)|Supabase (backend)]]
- [[_COMMUNITY_Tailwind CSS (dark theme)|Tailwind CSS (dark theme)]]
- [[_COMMUNITY_Three.js  @react-threefiber|Three.js / @react-three/fiber]]
- [[_COMMUNITY_TypeScript|TypeScript]]
- [[_COMMUNITY_Full undoredo history|Full undo/redo history]]
- [[_COMMUNITY_Vite|Vite]]
- [[_COMMUNITY_Web Audio API|Web Audio API]]
- [[_COMMUNITY_Zustand (state management)|Zustand (state management)]]
- [[_COMMUNITY_supabaseschema.sql|supabase/schema.sql]]
- [[_COMMUNITY_showSync.ts|showSync.ts]]
- [[_COMMUNITY_historySteps.ts|historySteps.ts]]
- [[_COMMUNITY_publishSteps|publishSteps]]

## God Nodes (most connected - your core abstractions)
1. `useShowStore` - 51 edges
2. `colors` - 32 edges
3. `fontSize` - 29 edges
4. `radius` - 28 edges
5. `spacing` - 26 edges
6. `fontWeight` - 22 edges
7. `compareFormations()` - 18 edges
8. `isSupabaseConfigured()` - 18 edges
9. `ShowState` - 18 edges
10. `compilerOptions` - 17 edges

## Surprising Connections (you probably didn't know these)
- `OnlineIndicator()` --indirect_call--> `handler()`  [INFERRED]
  src/components/TopBar.tsx → netlify/functions/generate-formation.ts
- `UserMenu()` --indirect_call--> `handler()`  [INFERRED]
  src/components/TopBar.tsx → netlify/functions/generate-formation.ts
- `useWindowSize()` --indirect_call--> `handler()`  [INFERRED]
  src/App.tsx → netlify/functions/generate-formation.ts
- `Dashboard()` --references--> `react`  [EXTRACTED]
  src/components/Dashboard.tsx → package.json
- `index.html (app entry HTML)` --conceptually_related_to--> `SPOTLINE`  [INFERRED]
  index.html → README.md

## Import Cycles
- None detected.

## Communities (45 total, 28 thin omitted)

### Community 0 - "Editor Panels & Modals"
Cohesion: 0.07
Nodes (59): Tab, ContextMenu, FormationTimeline(), HistoryMenu(), AudioPanel(), AudioPanelProps, SegmentRow(), CastPanel() (+51 more)

### Community 1 - "AI Formation Generation Logic"
Cohesion: 0.09
Nodes (33): APP_COLORS, hungarian(), ListKey, queueDelete(), HistorySnapshot, Shape, broadcast(), broadcastEdited() (+25 more)

### Community 2 - "Dashboard & App Shell"
Cohesion: 0.09
Nodes (39): react, AuthModal(), Dashboard(), DashboardProps, ProjectCard(), ProjectCardProps, SelectedView, SidebarItemProps (+31 more)

### Community 3 - "Project Documentation"
Cohesion: 0.15
Nodes (12): Google Fonts Inter, index.html (app entry HTML), #root div mount point, Spotline Formations (page title), Features, Keyboard Shortcuts, Quick Start (without Supabase), React 18 (+4 more)

### Community 4 - "types.ts"
Cohesion: 0.13
Nodes (26): AIPanel(), AIPanelProps, AudioSegmentBarProps, FormationBarProps, AIGeneratedPosition, AIGenerationOptions, AIGenerationResult, AIUsage (+18 more)

### Community 5 - "3D Stage Canvas"
Cohesion: 0.13
Nodes (17): SceneContent(), SceneContentProps, Stage3D(), CanvasProps, EMPTY_POINTS, StageCanvas(), useStageInteraction(), UseStageInteractionParams (+9 more)

### Community 6 - "Core Dependencies"
Cohesion: 0.04
Nodes (44): dependencies, @anthropic-ai/sdk, @hello-pangea/dnd, konva, lucide-react, @netlify/functions, react-colorful, react-dom (+36 more)

### Community 7 - "TS Config (App)"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, erasableSyntaxOnly, jsx, lib, module, moduleDetection, moduleResolution (+10 more)

### Community 8 - "TS Config (Node)"
Cohesion: 0.11
Nodes (17): compilerOptions, allowImportingTsExtensions, erasableSyntaxOnly, lib, module, moduleDetection, moduleResolution, noEmit (+9 more)

### Community 9 - "useShowStore"
Cohesion: 0.19
Nodes (20): SwapTools(), EphemeralPayload, FormationUpsert, PathUpdate, PositionUpdate, PresencePayload, useRealtimeSync(), compareFormations() (+12 more)

### Community 18 - "FormationMetrics.tsx"
Cohesion: 0.21
Nodes (14): describeBalance(), FormationMetrics(), MetricRow(), MetricStatus, statusIcon(), orientation(), pathCrossingPairs(), PerformerPath (+6 more)

### Community 20 - "useAuthStore"
Cohesion: 0.14
Nodes (17): client, extractJsonArray(), GenerateRequest, getAuthToken(), getUsageCount(), handler(), PerformerInput, PositionInput (+9 more)

### Community 42 - "showSync.ts"
Cohesion: 0.15
Nodes (23): changedFields(), cloneRows(), forgetRows(), hasUnsaved(), LIST_KEYS, LIST_TABLES, noteDeleted(), noteLocalChange() (+15 more)

### Community 43 - "historySteps.ts"
Cohesion: 0.31
Nodes (8): cancelsOut(), continuesTyping(), describeStep(), ListPatch, NOUNS, TYPED_FIELDS, typedField(), HistoryPatch

### Community 44 - "publishSteps"
Cohesion: 0.40
Nodes (5): Ordered, reindexFormations(), applyArrayPatch(), applyOrderedPatch(), applyPatch()

## Knowledge Gaps
- **174 isolated node(s):** `PerformerInput`, `PositionInput`, `GenerateRequest`, `PositionOutput`, `client` (+169 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **28 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `dependencies` connect `Core Dependencies` to `Dashboard & App Shell`?**
  _High betweenness centrality (0.145) - this node is a cross-community bridge._
- **Why does `Dashboard()` connect `Dashboard & App Shell` to `Editor Panels & Modals`?**
  _High betweenness centrality (0.145) - this node is a cross-community bridge._
- **Why does `react` connect `Dashboard & App Shell` to `Core Dependencies`?**
  _High betweenness centrality (0.142) - this node is a cross-community bridge._
- **What connects `PerformerInput`, `PositionInput`, `GenerateRequest` to the rest of the system?**
  _175 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Editor Panels & Modals` be split into smaller, more focused modules?**
  _Cohesion score 0.06591760299625468 - nodes in this community are weakly interconnected._
- **Should `AI Formation Generation Logic` be split into smaller, more focused modules?**
  _Cohesion score 0.08961593172119488 - nodes in this community are weakly interconnected._
- **Should `Dashboard & App Shell` be split into smaller, more focused modules?**
  _Cohesion score 0.09250693802035152 - nodes in this community are weakly interconnected._