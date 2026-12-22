export type LauncherKind = 'app' | 'website';

/** Id of the group a tile belongs to. Groups are user-defined; see services/launcherGroups.ts. */
export type LauncherCategory = string;

export type LauncherGroup = { id: string; name: string };

export type IconSet = 'Ionicons' | 'MaterialCommunityIcons' | 'FontAwesome5';

export type VectorIconSpec = {
  type?: 'vector';
  set: IconSet;
  name: string;
  color: string;
};

export type ImageIconSpec = {
  type: 'image';
  uri: string;
  backgroundColor?: string;
  auto?: boolean;
};

export type IconSpec = VectorIconSpec | ImageIconSpec;

export type LauncherItem = {
  id: string;
  name: string;
  kind: LauncherKind;
  target: string;
  icon: IconSpec;
  category?: LauncherCategory;
};
