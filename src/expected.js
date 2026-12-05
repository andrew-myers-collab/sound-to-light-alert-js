'use strict';
// Expected result of every synthetic test file, in time order. An empty list means no event.
module.exports = {
  'bell.wav': ['doorbell'],
  'bell_noisy.wav': ['doorbell'],
  'bell_twice.wav': ['doorbell'],
  'other_chime.wav': [],
  'cry.wav': ['cry'],
  'cry_quiet.wav': ['cry'],
  'cry_short.wav': [],
  'speech_like.wav': [],
  'music_like.wav': [],
  'phone_ring.wav': [],
  'bell_and_cry.wav': ['cry', 'doorbell'],
};
