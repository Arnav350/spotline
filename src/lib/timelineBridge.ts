// Lets the song list read the playhead and move it. The playhead changes every frame, so it lives
// in the timeline rather than the store; the timeline fills these in.
export const timelineBridge = {
  getTime: () => 0,
  seek: (() => {}) as (t: number) => void,
};
