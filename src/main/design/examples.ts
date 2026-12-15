import type { z } from 'zod'
import type { pieceSchema } from './pieces'

type P = z.input<typeof pieceSchema>
export interface Example {
  /** What it is, as someone would ask for it. */
  title: string
  /** Words that suggest this example, most typical first. */
  words: string[]
  plan: string
  pieces: P[]
}

/**
 * Well-made models for the AI to adapt. The local model is a good imitator and a poor
 * inventor, so this library is what makes complex requests come out well. One good
 * example improves a whole family of things. Look at any new one before keeping it.
 */
export const EXAMPLES: Example[] = [
  {
    title: 'a two-storey house, 120 mm wide',
    words: ['house', 'tree house', 'bird house', 'dog house', 'doll house', 'home', 'cottage', 'farmhouse', 'cabin', 'villa', 'mansion', 'bungalow', 'barn', 'shed', 'shop', 'store', 'inn', 'school', 'building', 'hut', 'garage', 'birdhouse', 'dollhouse'],
    plan: 'Plinth 124 x 82. Walls 112 x 64 x 60 with siding. Wide shingled roof. Porch with posts and its own gable in front of the door, steps up to it. Two dormers and a chimney on the roof. Windows on both floors of all four sides.',
    pieces: [
      { id: 'plinth', shape: 'box', wide: 120, deep: 72, tall: 4, on: 'ground', at: [[0, 0]], color: 'gray' },
      { id: 'walls', shape: 'box', wide: 112, deep: 64, tall: 60, on: 'plinth', color: 'cream', lines: 'across' },
      { id: 'roof', shape: 'roof', wide: 124, deep: 80, tall: 38, on: 'walls', color: 'dark_gray' },
      { id: 'porch_floor', shape: 'box', wide: 46, deep: 20, tall: 4, on: 'walls', sides: ['front'], at: [[50, 0]], color: 'gray' },
      { id: 'porch_posts', shape: 'column', wide: 4, deep: 4, tall: 25, on: 'porch_floor', at: [[4, 10], [96, 10]], color: 'white' },
      { id: 'porch_beam', shape: 'box', wide: 48, deep: 20, tall: 3, on: 'walls', sides: ['front'], at: [[50, 51]], color: 'white' },
      { id: 'porch_roof', shape: 'roof_end', wide: 54, deep: 24, tall: 14, on: 'porch_beam', color: 'dark_gray' },
      { id: 'steps', shape: 'stairs', wide: 20, deep: 9, tall: 4, on: 'porch_floor', sides: ['front'], at: [[50, 0]], color: 'gray' },
      { id: 'front_door', shape: 'door', wide: 14, deep: 2.5, tall: 24, on: 'walls', sides: ['front'], at: [[50, 11]], color: 'red', color2: 'white' },
      { id: 'front_windows', shape: 'window', wide: 15, deep: 2.5, tall: 19, on: 'walls', sides: ['front'], at: [[9, 20], [91, 20], [9, 88], [50, 88], [91, 88]], color: 'white' },
      { id: 'back_windows', shape: 'window', wide: 15, deep: 2.5, tall: 19, on: 'walls', sides: ['back'], at: [[12, 20], [50, 20], [88, 20], [12, 88], [50, 88], [88, 88]], color: 'white' },
      { id: 'side_windows', shape: 'window', wide: 13, deep: 2.5, tall: 19, on: 'walls', sides: ['left', 'right'], at: [[22, 20], [78, 20], [22, 88], [78, 88]], color: 'white' },
      { id: 'dormers', shape: 'box', wide: 18, deep: 22, tall: 17, on: 'roof', at: [[20, 18], [80, 18]], color: 'cream' },
      { id: 'dormer_roofs', shape: 'roof_end', wide: 23, deep: 27, tall: 10, on: 'dormers', color: 'dark_gray' },
      { id: 'dormer_windows', shape: 'window', wide: 10, deep: 1.5, tall: 10, on: 'dormers', sides: ['front'], at: [[50, 75]], color: 'white' },
      { id: 'chimney', shape: 'box', wide: 11, deep: 11, tall: 30, on: 'roof', at: [[66, 62]], color: 'red', lines: 'across' },
      { id: 'chimney_cap', shape: 'box', wide: 14, deep: 14, tall: 2.5, on: 'chimney', color: 'gray' }
    ]
  },
  {
    title: 'a castle, 150 mm wide',
    words: ['castle', 'fortress', 'fort', 'palace', 'citadel', 'keep', 'medieval', 'kingdom'],
    plan: 'Square courtyard wall 110 x 90 with battlements. Round towers at the four corners, taller than the wall, with cone roofs. Gatehouse with a doorway in the middle of the front. Tall square keep in the courtyard.',
    pieces: [
      { id: 'mound', shape: 'taper', wide: 156, deep: 136, tall: 6, on: 'ground', at: [[0, 0]], color: 'green', top: 94 },
      { id: 'walls', shape: 'box', wide: 110, deep: 90, tall: 34, on: 'mound', color: 'gray', lines: 'across' },
      { id: 'wall_top', shape: 'battlements', wide: 114, deep: 94, tall: 9, on: 'walls', color: 'gray' },
      { id: 'towers', shape: 'cylinder', wide: 30, deep: 30, tall: 58, on: 'mound', at: [[7, 6], [93, 6], [7, 94], [93, 94]], color: 'gray' },
      { id: 'tower_tops', shape: 'battlements', wide: 34, deep: 34, tall: 9, on: 'towers', color: 'gray', round: 1 },
      { id: 'tower_roofs', shape: 'cone', wide: 27, deep: 27, tall: 32, on: 'towers', color: 'red' },
      { id: 'flag_poles', shape: 'cylinder', wide: 1.6, deep: 1.6, tall: 16, on: 'tower_roofs', color: 'brown' },
      { id: 'flags', shape: 'box', wide: 1, deep: 9, tall: 6, on: 'flag_poles', sides: ['right'], at: [[50, 100]], color: 'yellow' },
      { id: 'tower_windows', shape: 'arch', wide: 5, deep: 2, tall: 11, on: 'towers', sides: ['front', 'left', 'right', 'back'], at: [[50, 70]], color: 'black', cut: true },
      { id: 'gatehouse', shape: 'box', wide: 36, deep: 14, tall: 44, on: 'walls', sides: ['front'], at: [[50, 0]], color: 'gray', lines: 'across' },
      { id: 'gatehouse_top', shape: 'battlements', wide: 40, deep: 18, tall: 8, on: 'gatehouse', color: 'gray' },
      { id: 'gateway', shape: 'arch', wide: 18, deep: 4, tall: 26, on: 'gatehouse', sides: ['front'], at: [[50, 0]], color: 'black', cut: true },
      { id: 'gate', shape: 'arch', wide: 17.6, deep: 1.5, tall: 25.8, on: 'gateway', sides: ['front'], color: 'brown' },
      { id: 'gate_bands', shape: 'box', wide: 17, deep: 1, tall: 1.8, on: 'gate', sides: ['front'], at: [[50, 18], [50, 55]], color: 'black' },
      { id: 'drawbridge', shape: 'box', wide: 18, deep: 20, tall: 2, on: 'gatehouse', sides: ['front'], at: [[50, 0]], color: 'brown' },
      { id: 'keep', shape: 'box', wide: 44, deep: 40, tall: 50, on: 'walls', at: [[50, 62]], color: 'gray', lines: 'across' },
      { id: 'keep_top', shape: 'battlements', wide: 49, deep: 45, tall: 9, on: 'keep', color: 'gray' },
      { id: 'keep_roof', shape: 'pyramid', wide: 38, deep: 34, tall: 26, on: 'keep', color: 'red' },
      { id: 'keep_windows', shape: 'window', wide: 8, deep: 1.5, tall: 14, on: 'keep', sides: ['front', 'back', 'left', 'right'], at: [[20, 72], [80, 72]], color: 'dark_gray', color2: 'yellow' }
    ]
  },
  {
    title: 'a pickup truck, 130 mm long',
    words: ['truck', 'pickup', 'lorry', 'jeep', 'van', 'tractor', 'bus', 'ambulance', 'trailer', 'camper', 'vehicle', 'suv'],
    plan: '130 long, 50 deep, nose to the right. Low body along the whole length, hood at the right, cab in the middle with a sloping roof block, open bed with side walls at the left. Four big wheels, bumpers, lights, grille, door lines, mirrors.',
    pieces: [
      { id: 'body', shape: 'box', wide: 126, deep: 48, tall: 16, on: 'ground', at: [[0, 0]], color: 'red', round: 2.5 },
      { id: 'hood', shape: 'box', wide: 36, deep: 45, tall: 8, on: 'body', at: [[98, 50]], color: 'red', round: 3 },
      { id: 'cab', shape: 'taper', wide: 42, deep: 46, tall: 21, on: 'body', at: [[58, 50]], color: 'light_blue', top: 76 },
      { id: 'cab_roof', shape: 'box', wide: 35, deep: 38, tall: 3.5, on: 'cab', color: 'red', round: 1.5 },
      { id: 'cab_pillars', shape: 'taper', wide: 5, deep: 47, tall: 21.2, on: 'body', at: [[54, 50]], color: 'red', top: 76 },
      { id: 'bed_sides', shape: 'box', wide: 46, deep: 4, tall: 10, on: 'body', at: [[2, 1], [2, 99]], color: 'red', round: 1 },
      { id: 'tailgate', shape: 'box', wide: 4, deep: 42, tall: 10, on: 'body', at: [[1, 50]], color: 'red', round: 1 },
      { id: 'bed_front', shape: 'box', wide: 3, deep: 42, tall: 12, on: 'body', at: [[38, 50]], color: 'red' },
      { id: 'wheels', shape: 'tire', wide: 25, deep: 8, tall: 25, on: 'body', sides: ['front', 'back'], at: [[12, 98], [89, 98]], color: 'black', color2: 'gray', sink: 4 },
      { id: 'fenders', shape: 'box', wide: 34, deep: 3, tall: 3.5, on: 'body', sides: ['front', 'back'], at: [[10, 96], [91, 96]], color: 'red', round: 1 },
      { id: 'grille', shape: 'box', wide: 26, deep: 1.5, tall: 10, on: 'body', sides: ['right'], at: [[50, 70]], color: 'black', lines: 'across' },
      { id: 'headlights', shape: 'wheel', wide: 7, deep: 2, tall: 7, on: 'body', sides: ['right'], at: [[8, 72], [92, 72]], color: 'yellow' },
      { id: 'bumpers', shape: 'box', wide: 50, deep: 4, tall: 5, on: 'body', sides: ['left', 'right'], at: [[50, 5]], color: 'gray', round: 1.5 },
      { id: 'tail_lights', shape: 'box', wide: 5, deep: 1.2, tall: 7, on: 'body', sides: ['left'], at: [[4, 80], [96, 80]], color: 'orange' },
      { id: 'door_lines', shape: 'box', wide: 0.8, deep: 0.6, tall: 14, on: 'body', sides: ['front', 'back'], at: [[39, 50], [66, 50]], color: 'black', cut: true },
      { id: 'door_handles', shape: 'box', wide: 5, deep: 1.2, tall: 1.5, on: 'body', sides: ['front', 'back'], at: [[44, 82]], color: 'gray' },
      { id: 'mirrors', shape: 'box', wide: 3, deep: 5, tall: 5, on: 'cab', sides: ['front', 'back'], at: [[92, 8]], color: 'black', round: 1 }
    ]
  },
  {
    title: 'a car, 120 mm long',
    words: ['car', 'sedan', 'taxi', 'racecar', 'racing', 'sports', 'limousine', 'beetle', 'coupe', 'convertible', 'police'],
    plan: '120 long, 48 deep, low and wide, nose to the right. Rounded lower body, glass cabin that narrows upward set slightly to the left, roof on top. Four wheels half sunk into the body, bumpers, lights, spoiler.',
    pieces: [
      { id: 'body', shape: 'box', wide: 120, deep: 48, tall: 17, on: 'ground', at: [[0, 0]], color: 'blue', round: 6 },
      { id: 'cabin', shape: 'taper', wide: 66, deep: 43, tall: 15, on: 'body', at: [[36, 50]], color: 'black', top: 68 },
      { id: 'roof', shape: 'box', wide: 47, deep: 31, tall: 2.5, on: 'cabin', color: 'blue', round: 1.1 },
      { id: 'pillars', shape: 'taper', wide: 4, deep: 44, tall: 15.2, on: 'body', at: [[43, 50]], color: 'blue', top: 68 },
      { id: 'wheels', shape: 'tire', wide: 25, deep: 9, tall: 25, on: 'body', sides: ['front', 'back'], at: [[13, 88], [87, 88]], color: 'black', color2: 'gray', sink: 7.5 },
      { id: 'sills', shape: 'box', wide: 50, deep: 2, tall: 4, on: 'body', sides: ['front', 'back'], at: [[50, 4]], color: 'black', round: 0.8 },
      { id: 'headlights', shape: 'ball', wide: 8, deep: 8, tall: 8, on: 'body', sides: ['right'], at: [[12, 62], [88, 62]], color: 'white', sink: 5 },
      { id: 'grille', shape: 'box', wide: 20, deep: 1.5, tall: 5, on: 'body', sides: ['right'], at: [[50, 40]], color: 'black' },
      { id: 'tail_lights', shape: 'box', wide: 9, deep: 1.5, tall: 4, on: 'body', sides: ['left'], at: [[12, 62], [88, 62]], color: 'red' },
      { id: 'door_lines', shape: 'box', wide: 0.8, deep: 0.6, tall: 12, on: 'body', sides: ['front', 'back'], at: [[34, 60], [60, 60]], color: 'black', cut: true },
      { id: 'spoiler_posts', shape: 'box', wide: 3, deep: 2, tall: 7, on: 'body', at: [[5, 20], [5, 80]], color: 'black' },
      { id: 'spoiler', shape: 'box', wide: 11, deep: 44, tall: 2, on: 'body', at: [[2, 50]], color: 'blue', sink: -7 },
      { id: 'mirrors', shape: 'box', wide: 4, deep: 4, tall: 3.5, on: 'cabin', sides: ['front', 'back'], at: [[88, 5]], color: 'blue', round: 1 }
    ]
  },
  {
    title: 'a small propeller plane, 120 mm long',
    words: ['plane', 'airplane', 'aeroplane', 'aircraft', 'fighter', 'glider', 'biplane', 'drone', 'helicopter'],
    plan: '120 long, wings 140 across, nose to the right. Round fuselage lying left to right with a rounded nose and a tail cone. Wings on both flanks near the middle, small tailplane and fin at the left end, propeller on the nose, canopy on top, wheels below.',
    pieces: [
      { id: 'fuselage', shape: 'bar', wide: 70, deep: 24, tall: 24, on: 'ground', at: [[0, 0]], color: 'red' },
      { id: 'nose', shape: 'spike', wide: 24, deep: 12, tall: 24, on: 'fuselage', sides: ['right'], color: 'white', top: 72 },
      { id: 'tail', shape: 'spike', wide: 24, deep: 38, tall: 24, on: 'fuselage', sides: ['left'], color: 'red', top: 30 },
      { id: 'spinner', shape: 'nose', wide: 9, deep: 9, tall: 9, on: 'nose', sides: ['right'], color: 'dark_gray' },
      { id: 'propeller', shape: 'box', wide: 5, deep: 1.6, tall: 48, on: 'nose', sides: ['right'], color: 'brown', round: 2 },
      { id: 'wings', shape: 'box', wide: 28, deep: 58, tall: 3.5, on: 'fuselage', sides: ['front', 'back'], at: [[68, 30]], color: 'white', round: 1.5, sink: 1 },
      { id: 'tailplane', shape: 'box', wide: 15, deep: 22, tall: 2.5, on: 'tail', sides: ['front', 'back'], at: [[8, 50]], color: 'white', round: 1, sink: 2 },
      { id: 'fin', shape: 'taper', wide: 18, deep: 2.6, tall: 22, on: 'tail', at: [[4, 50]], color: 'red', top: 60 },
      { id: 'canopy', shape: 'dome', wide: 17, deep: 17, tall: 12, on: 'fuselage', at: [[55, 50]], color: 'light_blue' },
      { id: 'gear_legs', shape: 'box', wide: 3, deep: 2, tall: 10, on: 'fuselage', sides: ['bottom'], at: [[82, 12], [82, 88]], color: 'dark_gray' },
      { id: 'gear_wheels', shape: 'tire', wide: 12, deep: 4, tall: 12, on: 'gear_legs', sides: ['front'], at: [[50, 0]], color: 'black', color2: 'white' }
    ]
  },
  {
    title: 'a sailing boat, 130 mm long',
    words: ['boat', 'sailboat', 'yacht', 'ferry', 'tugboat', 'submarine', 'canoe', 'vessel', 'cruise'],
    plan: '130 long, bow to the right. Hull that is wider at the deck than at the keel with a pointed bow, wooden deck with a cabin, tall mast with a boom and two sails, railings, rudder.',
    pieces: [
      { id: 'hull', shape: 'taper', wide: 78, deep: 26, tall: 20, on: 'ground', at: [[-12, 0]], color: 'white', top: 120 },
      { id: 'bow', shape: 'prow', wide: 31, deep: 34, tall: 20, on: 'hull', sides: ['right'], at: [[50, 100]], color: 'white' },
      { id: 'deck', shape: 'box', wide: 90, deep: 29, tall: 1.5, on: 'hull', color: 'tan', lines: 'across' },
      { id: 'stripe', shape: 'box', wide: 88, deep: 1, tall: 2.5, on: 'hull', sides: ['front', 'back'], at: [[50, 82]], color: 'blue' },
      { id: 'cabin', shape: 'box', wide: 34, deep: 20, tall: 12, on: 'deck', at: [[38, 50]], color: 'white', round: 2 },
      { id: 'cabin_roof', shape: 'box', wide: 38, deep: 23, tall: 2, on: 'cabin', color: 'blue', round: 0.8 },
      { id: 'portholes', shape: 'wheel', wide: 5, deep: 1, tall: 5, on: 'cabin', sides: ['front', 'back'], at: [[14, 55], [50, 55], [86, 55]], color: 'light_blue' },
      { id: 'mast', shape: 'cylinder', wide: 3.5, deep: 3.5, tall: 120, on: 'deck', at: [[66, 50]], color: 'brown' },
      { id: 'boom', shape: 'spike', wide: 2.6, deep: 56, tall: 2.6, top: 100, on: 'mast', sides: ['left'], at: [[50, 19]], color: 'brown' },
      { id: 'main_sail', shape: 'fin', wide: 1.4, deep: 52, tall: 90, on: 'mast', sides: ['left'], at: [[50, 92]], color: 'cream' },
      { id: 'front_sail', shape: 'fin', wide: 1.4, deep: 34, tall: 78, on: 'mast', sides: ['right'], at: [[50, 60]], color: 'red' },
      { id: 'flag', shape: 'box', wide: 1, deep: 10, tall: 6, on: 'mast', sides: ['left'], at: [[50, 100]], color: 'red' },
      { id: 'rails', shape: 'fence', wide: 42, deep: 1.2, tall: 8, on: 'deck', at: [[2, 1], [2, 99]], color: 'gray' },
      { id: 'rudder', shape: 'box', wide: 2, deep: 8, tall: 18, on: 'hull', sides: ['left'], at: [[50, 10]], color: 'brown' }
    ]
  },
  {
    title: 'a space rocket, 160 mm tall',
    words: ['rocket', 'space ship', 'space shuttle', 'spaceship', 'spacecraft', 'shuttle', 'ufo', 'satellite', 'lander'],
    plan: '160 tall, body 34 across. Engine bell at the bottom, striped round body, narrowing nose with a tip. Four fins around the base, two side boosters, round windows and a hatch.',
    pieces: [
      { id: 'pad', shape: 'cylinder', wide: 74, deep: 74, tall: 3, on: 'ground', at: [[0, 0]], color: 'dark_gray' },
      { id: 'engine', shape: 'cone', wide: 28, deep: 28, tall: 14, on: 'pad', color: 'gray', top: 62 },
      { id: 'body', shape: 'cylinder', wide: 34, deep: 34, tall: 84, on: 'engine', color: 'white' },
      { id: 'bands', shape: 'cylinder', wide: 35, deep: 35, tall: 5, on: 'body', color: 'red', sink: 14 },
      { id: 'lower_band', shape: 'cylinder', wide: 35, deep: 35, tall: 8, on: 'body', color: 'red', sink: 80 },
      { id: 'shoulder', shape: 'cone', wide: 34, deep: 34, tall: 16, on: 'body', color: 'red', top: 74 },
      { id: 'nose_cone', shape: 'cone', wide: 25.2, deep: 25.2, tall: 30, on: 'shoulder', color: 'red', top: 12 },
      { id: 'tip', shape: 'ball', wide: 4, deep: 4, tall: 4, on: 'nose_cone', color: 'yellow' },
      { id: 'fins', shape: 'fin', wide: 2.5, deep: 20, tall: 38, on: 'body', sides: ['front', 'back', 'left', 'right'], at: [[50, 0]], color: 'red', sink: 0.5 },
      { id: 'window', shape: 'wheel', wide: 14, deep: 3, tall: 14, on: 'body', sides: ['front'], at: [[50, 76]], color: 'gray' },
      { id: 'window_glass', shape: 'nose', wide: 10, deep: 2, tall: 10, on: 'window', sides: ['front'], color: 'light_blue' },
      { id: 'small_windows', shape: 'wheel', wide: 7, deep: 2, tall: 7, on: 'body', sides: ['front', 'back'], at: [[50, 52], [50, 36]], color: 'light_blue' },
      { id: 'hatch', shape: 'arch', wide: 10, deep: 1.5, tall: 17, on: 'body', sides: ['left', 'right'], at: [[50, 62]], color: 'gray' }
    ]
  },
  {
    title: 'a friendly robot, 110 mm tall',
    words: ['robot', 'android', 'mech', 'droid', 'cyborg', 'bot', 'alien', 'astronaut', 'minifigure', 'toy'],
    plan: '110 tall. Big feet, two legs, rounded body with a control panel, arms hanging from round shoulders at the left and right, square head on a neck with big eyes, mouth, ears and an antenna.',
    pieces: [
      { id: 'feet', shape: 'box', wide: 19, deep: 28, tall: 9, on: 'ground', at: [[-13, -2], [13, -2]], color: 'dark_gray', round: 3 },
      { id: 'legs', shape: 'cylinder', wide: 11, deep: 11, tall: 16, on: 'feet', at: [[50, 62]], color: 'gray' },
      { id: 'hips', shape: 'box', wide: 42, deep: 24, tall: 8, on: 'ground', at: [[0, 1]], color: 'dark_gray', round: 2, sink: -25 },
      { id: 'body', shape: 'box', wide: 50, deep: 32, tall: 38, on: 'hips', color: 'blue', round: 5 },
      { id: 'panel', shape: 'box', wide: 30, deep: 2, tall: 20, on: 'body', sides: ['front'], at: [[50, 55]], color: 'white', round: 0.8 },
      { id: 'dials', shape: 'wheel', wide: 6, deep: 2, tall: 6, on: 'panel', sides: ['front'], at: [[12, 80], [50, 80], [88, 80]], color: 'red' },
      { id: 'speaker', shape: 'box', wide: 22, deep: 1.2, tall: 6, on: 'panel', sides: ['front'], at: [[50, 18]], color: 'dark_gray', lines: 'up' },
      { id: 'shoulders', shape: 'ball', wide: 15, deep: 15, tall: 15, on: 'body', sides: ['left', 'right'], at: [[50, 88]], color: 'gray', sink: 3 },
      { id: 'arms', shape: 'cylinder', wide: 9, deep: 9, tall: 24, on: 'shoulders', sides: ['bottom'], at: [[50, 50]], color: 'gray' },
      { id: 'hands', shape: 'ball', wide: 13, deep: 13, tall: 13, on: 'arms', sides: ['bottom'], color: 'blue' },
      { id: 'neck', shape: 'cylinder', wide: 15, deep: 15, tall: 4, on: 'body', color: 'gray' },
      { id: 'head', shape: 'box', wide: 42, deep: 30, tall: 28, on: 'neck', color: 'blue', round: 5 },
      { id: 'face', shape: 'box', wide: 34, deep: 1.5, tall: 19, on: 'head', sides: ['front'], at: [[50, 50]], color: 'black', round: 0.7 },
      { id: 'eyes', shape: 'wheel', wide: 9, deep: 2, tall: 9, on: 'face', sides: ['front'], at: [[18, 78], [82, 78]], color: 'light_blue' },
      { id: 'mouth', shape: 'box', wide: 14, deep: 1.2, tall: 2.5, on: 'face', sides: ['front'], at: [[50, 16]], color: 'light_blue' },
      { id: 'ears', shape: 'wheel', wide: 12, deep: 4, tall: 12, on: 'head', sides: ['left', 'right'], color: 'gray' },
      { id: 'antenna', shape: 'cylinder', wide: 2.2, deep: 2.2, tall: 12, on: 'head', color: 'gray' },
      { id: 'antenna_tip', shape: 'ball', wide: 6, deep: 6, tall: 6, on: 'antenna', color: 'red' }
    ]
  },
  {
    title: 'a standing dog, 100 mm long',
    words: ['dog', 'cat', 'horse', 'cow', 'pig', 'sheep', 'lion', 'tiger', 'bear', 'fox', 'wolf', 'elephant', 'puppy', 'kitten', 'animal', 'pony', 'goat', 'deer', 'dinosaur', 'dragon', 'mouse', 'rabbit', 'giraffe', 'unicorn', 'rhino'],
    plan: '100 long, 80 tall, head to the right. Long rounded body held up by four legs with paws, chest block, neck, rounded head with a muzzle to the right, black nose, eyes, hanging ears on both flanks, tail at the left.',
    pieces: [
      { id: 'body', shape: 'box', wide: 64, deep: 28, tall: 28, on: 'ground', at: [[0, 0]], color: 'tan', round: 11 },
      { id: 'legs', shape: 'cone', wide: 13, deep: 13, tall: 26, on: 'body', sides: ['bottom'], at: [[6, 4], [94, 4], [6, 96], [94, 96]], color: 'tan', top: 100, sink: 5 },
      { id: 'paws', shape: 'box', wide: 16, deep: 13, tall: 6, on: 'legs', sides: ['bottom'], at: [[80, 50]], color: 'white', round: 2.5, sink: 3 },
      { id: 'chest', shape: 'ball', wide: 31, deep: 31, tall: 31, on: 'body', sides: ['right'], at: [[50, 50]], color: 'tan', sink: 24 },
      { id: 'neck', shape: 'cylinder', wide: 20, deep: 20, tall: 20, on: 'body', at: [[96, 50]], color: 'tan', sink: 6 },
      { id: 'collar', shape: 'cylinder', wide: 22, deep: 22, tall: 4, on: 'neck', color: 'red', sink: 7 },
      { id: 'head', shape: 'box', wide: 32, deep: 30, tall: 27, on: 'neck', at: [[20, 50]], color: 'tan', round: 10, sink: 5 },
      { id: 'muzzle', shape: 'box', wide: 18, deep: 18, tall: 13, on: 'head', sides: ['right'], at: [[50, 12]], color: 'white', round: 5, sink: 4 },
      { id: 'nose', shape: 'ball', wide: 7, deep: 7, tall: 7, on: 'muzzle', sides: ['right'], at: [[50, 95]], color: 'black', sink: 3 },
      { id: 'eyes', shape: 'ball', wide: 5.5, deep: 5.5, tall: 5.5, on: 'head', sides: ['right'], at: [[16, 70], [84, 70]], color: 'black', sink: 1.5 },
      { id: 'ears', shape: 'box', wide: 13, deep: 5, tall: 23, on: 'head', sides: ['front', 'back'], at: [[28, 60]], color: 'brown', round: 2.2, sink: 1 },
      { id: 'tail', shape: 'cone', wide: 8, deep: 8, tall: 30, on: 'body', at: [[3, 50]], color: 'tan', top: 60, sink: 4 }
    ]
  },
  {
    title: 'a writing desk with drawers, 140 mm wide',
    words: ['desk', 'table', 'dresser', 'cabinet', 'wardrobe', 'nightstand', 'cupboard', 'furniture', 'bench', 'piano', 'kitchen', 'stove', 'workbench', 'chest', 'tv'],
    plan: '140 wide, 62 deep, 78 tall. Two drawer pedestals on feet, wide top with an overhang, modesty panel at the back, drawers with fronts and knobs, raised shelf with books at the back of the top.',
    pieces: [
      { id: 'pedestals', shape: 'box', wide: 38, deep: 54, tall: 62, on: 'ground', at: [[-47, 0], [47, 0]], color: 'brown' },
      { id: 'feet', shape: 'box', wide: 42, deep: 58, tall: 5, on: 'pedestals', sides: ['bottom'], color: 'black' },
      { id: 'back_panel', shape: 'box', wide: 58, deep: 3, tall: 40, on: 'ground', at: [[0, 24]], color: 'brown', sink: -22 },
      { id: 'top', shape: 'box', wide: 142, deep: 62, tall: 5, on: 'ground', at: [[0, 0]], color: 'tan', round: 1.5, sink: -62 },
      { id: 'drawers', shape: 'box', wide: 32, deep: 2, tall: 16, on: 'pedestals', sides: ['front'], at: [[50, 6], [50, 50], [50, 94]], color: 'tan', round: 0.8 },
      { id: 'knobs', shape: 'wheel', wide: 4.5, deep: 3, tall: 4.5, on: 'drawers', sides: ['front'], color: 'yellow' },
      { id: 'middle_drawer', shape: 'box', wide: 54, deep: 46, tall: 9, on: 'top', sides: ['bottom'], color: 'brown' },
      { id: 'middle_front', shape: 'box', wide: 50, deep: 2, tall: 6.5, on: 'middle_drawer', sides: ['front'], color: 'tan', round: 0.6 },
      { id: 'middle_knobs', shape: 'wheel', wide: 4, deep: 3, tall: 4, on: 'middle_front', sides: ['front'], at: [[25, 50], [75, 50]], color: 'yellow' },
      { id: 'shelf_ends', shape: 'box', wide: 3, deep: 16, tall: 24, on: 'top', at: [[3, 98], [97, 98]], color: 'brown' },
      { id: 'shelf_board', shape: 'box', wide: 134, deep: 17, tall: 3, on: 'top', at: [[50, 98]], color: 'tan', sink: -24 },
      { id: 'books', shape: 'box', wide: 5, deep: 12, tall: 19, on: 'top', at: [[8, 94], [17, 94], [26, 94]], color: 'red' },
      { id: 'more_books', shape: 'box', wide: 5, deep: 12, tall: 16, on: 'top', at: [[12.5, 94], [21.5, 94]], color: 'dark_green' },
      { id: 'lamp_base', shape: 'cylinder', wide: 15, deep: 15, tall: 2.5, on: 'top', at: [[92, 40]], color: 'dark_gray' },
      { id: 'lamp_stem', shape: 'cylinder', wide: 2.5, deep: 2.5, tall: 22, on: 'lamp_base', color: 'dark_gray' },
      { id: 'lamp_shade', shape: 'cone', wide: 20, deep: 20, tall: 13, on: 'lamp_stem', color: 'green', top: 50, sink: 4 }
    ]
  },
  {
    title: 'an armchair, 80 mm wide',
    words: ['chair', 'armchair', 'sofa', 'couch', 'throne', 'stool', 'bed', 'seat', 'recliner', 'crib'],
    plan: '80 wide, 76 deep, 84 tall. Base on four short legs, two armrests, tall back leaning block at the rear, thick rounded seat cushion, back cushion and a small pillow.',
    pieces: [
      { id: 'base', shape: 'box', wide: 78, deep: 70, tall: 18, on: 'ground', at: [[0, 0]], color: 'green', round: 3 },
      { id: 'legs', shape: 'cone', wide: 9, deep: 9, tall: 10, on: 'base', sides: ['bottom'], at: [[4, 5], [96, 5], [4, 95], [96, 95]], color: 'brown', top: 140 },
      { id: 'arms', shape: 'box', wide: 15, deep: 64, tall: 24, on: 'base', at: [[0, 10], [100, 10]], color: 'green', round: 5, sink: 1 },
      { id: 'back', shape: 'box', wide: 78, deep: 17, tall: 56, on: 'base', at: [[50, 100]], color: 'green', round: 6, sink: 1 },
      { id: 'seat_cushion', shape: 'box', wide: 48, deep: 54, tall: 13, on: 'base', at: [[50, 2]], color: 'cream', round: 4, sink: 0.5 },
      { id: 'back_cushion', shape: 'box', wide: 47, deep: 10, tall: 36, on: 'back', sides: ['front'], at: [[50, 70]], color: 'cream', round: 4, sink: 1 },
      { id: 'pillow', shape: 'box', wide: 22, deep: 7, tall: 20, on: 'back_cushion', sides: ['front'], at: [[30, 20]], color: 'orange', round: 3, sink: 1 },
      { id: 'arm_fronts', shape: 'wheel', wide: 11, deep: 1.5, tall: 11, on: 'arms', sides: ['front'], at: [[50, 85]], color: 'dark_green' },
      { id: 'piping', shape: 'box', wide: 74, deep: 1.2, tall: 1.5, on: 'base', sides: ['front'], at: [[50, 20]], color: 'dark_green' }
    ]
  },
  {
    title: 'an old windmill, 150 mm tall',
    words: ['windmill', 'mill', 'tower', 'silo', 'watchtower', 'turret', 'minaret', 'pagoda', 'water tower', 'clock tower'],
    plan: '150 tall. Grassy base, tapering round stone tower, wooden balcony with posts, cap with a dome, four lattice sails in a cross on the front, door with steps, windows up the tower.',
    pieces: [
      { id: 'hill', shape: 'cone', wide: 96, deep: 96, tall: 8, on: 'ground', at: [[0, 0]], color: 'green', top: 80 },
      { id: 'tower', shape: 'cone', wide: 56, deep: 56, tall: 88, on: 'hill', color: 'cream', top: 66 },
      { id: 'balcony', shape: 'cylinder', wide: 64, deep: 64, tall: 3, on: 'tower', color: 'brown', sink: 60 },
      { id: 'balcony_posts', shape: 'cylinder', wide: 2, deep: 2, tall: 10, on: 'balcony', at: [[50, 0], [82, 12], [100, 50], [82, 88], [50, 100], [18, 88], [0, 50], [18, 12]], color: 'brown' },
      { id: 'cap_ring', shape: 'cylinder', wide: 42, deep: 42, tall: 4, on: 'tower', color: 'brown' },
      { id: 'cap', shape: 'dome', wide: 40, deep: 40, tall: 24, on: 'cap_ring', color: 'dark_gray' },
      { id: 'axle', shape: 'spike', wide: 8, deep: 16, tall: 8, on: 'cap_ring', sides: ['front'], at: [[50, 100]], color: 'brown', top: 90, sink: 2 },
      { id: 'sail_spars', shape: 'box', wide: 3.5, deep: 2, tall: 104, on: 'axle', sides: ['front'], color: 'brown' },
      { id: 'cross_spars', shape: 'box', wide: 104, deep: 2, tall: 3.5, on: 'axle', sides: ['front'], color: 'brown' },
      { id: 'sails_up_down', shape: 'box', wide: 13, deep: 1.4, tall: 36, on: 'sail_spars', sides: ['front'], at: [[0, 0], [100, 100]], color: 'white', lines: 'across', sink: 1 },
      { id: 'sails_across', shape: 'box', wide: 36, deep: 1.4, tall: 13, on: 'cross_spars', sides: ['front'], at: [[0, 100], [100, 0]], color: 'white', lines: 'up', sink: 1 },
      { id: 'hub', shape: 'nose', wide: 10, deep: 5, tall: 10, on: 'sail_spars', sides: ['front'], color: 'red' },
      { id: 'door', shape: 'door', wide: 14, deep: 4, tall: 24, on: 'tower', sides: ['left'], at: [[50, 0]], color: 'red', color2: 'white', sink: 1 },
      { id: 'windows', shape: 'window', wide: 9, deep: 3, tall: 12, on: 'tower', sides: ['front', 'right', 'back'], at: [[50, 16], [50, 62]], color: 'white', sink: 0.8 }
    ]
  },
  {
    title: 'an electronics case with a lid, 90 mm wide',
    words: ['electronics case', 'enclosure', 'electronics box', 'computer case', 'radio', 'speaker', 'camera', 'console', 'computer', 'phone', 'printer', 'arcade machine', 'controller', 'arcade', 'toolbox', 'gameboy', 'microwave', 'raspberry'],
    plan: '90 x 60 x 30. Rounded hollow body on rubber feet, lid with a raised edge and vent slots, recessed screen and buttons on the front, knob, cable openings at the back, screw posts at the corners.',
    pieces: [
      { id: 'body', shape: 'box', wide: 90, deep: 60, tall: 26, on: 'ground', at: [[0, 0]], color: 'dark_gray', round: 5, hollow: 2.4 },
      { id: 'feet', shape: 'cylinder', wide: 9, deep: 9, tall: 2.5, on: 'body', sides: ['bottom'], at: [[6, 8], [94, 8], [6, 92], [94, 92]], color: 'black' },
      { id: 'lid', shape: 'box', wide: 90, deep: 60, tall: 4, on: 'body', color: 'gray', round: 1.5 },
      { id: 'vents', shape: 'box', wide: 2.4, deep: 30, tall: 3, on: 'lid', at: [[30, 50], [36, 50], [42, 50], [48, 50], [54, 50], [60, 50], [66, 50]], color: 'black', cut: true },
      { id: 'screws', shape: 'cylinder', wide: 5, deep: 5, tall: 1, on: 'lid', at: [[5, 7], [95, 7], [5, 93], [95, 93]], color: 'yellow' },
      { id: 'screen_frame', shape: 'box', wide: 38, deep: 2, tall: 18, on: 'body', sides: ['front'], at: [[12, 50]], color: 'black', round: 0.9 },
      { id: 'screen', shape: 'box', wide: 33, deep: 0.8, tall: 13, on: 'screen_frame', sides: ['front'], color: 'light_blue' },
      { id: 'buttons', shape: 'wheel', wide: 6, deep: 2, tall: 6, on: 'body', sides: ['front'], at: [[60, 30], [70, 30], [60, 75], [70, 75]], color: 'red' },
      { id: 'knob', shape: 'wheel', wide: 15, deep: 7, tall: 15, on: 'body', sides: ['front'], at: [[94, 50]], color: 'black' },
      { id: 'knob_mark', shape: 'box', wide: 1.4, deep: 0.6, tall: 5, on: 'knob', sides: ['front'], at: [[50, 92]], color: 'white' },
      { id: 'ports', shape: 'box', wide: 12, deep: 2.6, tall: 7, on: 'body', sides: ['back'], at: [[14, 40], [36, 40]], color: 'black', cut: true },
      { id: 'power_hole', shape: 'wheel', wide: 9, deep: 2.6, tall: 9, on: 'body', sides: ['back'], at: [[85, 45]], color: 'black', cut: true }
    ]
  },
  {
    title: 'a skyscraper, 180 mm tall',
    words: ['skyscraper', 'office', 'apartment', 'hotel', 'hospital', 'factory', 'city', 'modern', 'museum', 'bank', 'stadium', 'library', 'station'],
    plan: '180 tall. Paved base, entrance hall with columns, tall main shaft with rows of windows, two setbacks each smaller than the one below, roof equipment and a spire.',
    pieces: [
      { id: 'plaza', shape: 'box', wide: 90, deep: 80, tall: 3, on: 'ground', at: [[0, 0]], color: 'gray' },
      { id: 'lobby', shape: 'box', wide: 64, deep: 54, tall: 16, on: 'plaza', color: 'tan' },
      { id: 'lobby_columns', shape: 'column', wide: 5, deep: 5, tall: 16, on: 'plaza', at: [[16, 6], [39, 6], [61, 6], [84, 6]], color: 'white' },
      { id: 'canopy', shape: 'box', wide: 70, deep: 66, tall: 3, on: 'lobby', at: [[50, 80]], color: 'white' },
      { id: 'doors', shape: 'door', wide: 12, deep: 2, tall: 14, on: 'lobby', sides: ['front'], at: [[38, 0], [62, 0]], color: 'light_blue', color2: 'dark_gray' },
      { id: 'shaft', shape: 'box', wide: 56, deep: 48, tall: 72, on: 'canopy', at: [[50, 60]], color: 'light_blue', lines: 'across' },
      { id: 'shaft_ribs', shape: 'box', wide: 2.5, deep: 2, tall: 72, on: 'shaft', sides: ['front', 'back', 'left', 'right'], at: [[0, 50], [25, 50], [50, 50], [75, 50], [100, 50]], color: 'white' },
      { id: 'ledge', shape: 'box', wide: 60, deep: 52, tall: 3, on: 'shaft', color: 'white' },
      { id: 'upper', shape: 'box', wide: 42, deep: 36, tall: 38, on: 'ledge', color: 'light_blue', lines: 'across' },
      { id: 'upper_ribs', shape: 'box', wide: 2.5, deep: 2, tall: 38, on: 'upper', sides: ['front', 'back', 'left', 'right'], at: [[0, 50], [33, 50], [67, 50], [100, 50]], color: 'white' },
      { id: 'upper_ledge', shape: 'box', wide: 46, deep: 40, tall: 2.5, on: 'upper', color: 'white' },
      { id: 'crown', shape: 'taper', wide: 30, deep: 26, tall: 16, on: 'upper_ledge', color: 'dark_gray', top: 45 },
      { id: 'spire', shape: 'cone', wide: 5, deep: 5, tall: 34, on: 'crown', color: 'gray', top: 25 }
    ]
  },
  {
    title: 'a lighthouse, 160 mm tall',
    words: ['lighthouse', 'beacon'],
    plan: '160 tall. Rocky base, tapering round tower with red and white bands, gallery with a railing, glass lantern room with a light, red cap, door and small windows, keeper\'s cottage beside it.',
    pieces: [
      { id: 'rock', shape: 'taper', wide: 112, deep: 80, tall: 10, on: 'ground', at: [[0, 0]], color: 'dark_gray', top: 92 },
      { id: 'band_1', shape: 'cone', wide: 44, deep: 44, tall: 22, on: 'rock', at: [[12, 50]], color: 'white', top: 92 },
      { id: 'band_2', shape: 'cone', wide: 40.5, deep: 40.5, tall: 22, on: 'band_1', color: 'red', top: 92 },
      { id: 'band_3', shape: 'cone', wide: 37.2, deep: 37.2, tall: 22, on: 'band_2', color: 'white', top: 92 },
      { id: 'band_4', shape: 'cone', wide: 34.2, deep: 34.2, tall: 22, on: 'band_3', color: 'red', top: 92 },
      { id: 'gallery', shape: 'cylinder', wide: 44, deep: 44, tall: 3, on: 'band_4', color: 'black' },
      { id: 'gallery_posts', shape: 'cylinder', wide: 1.6, deep: 1.6, tall: 8, on: 'gallery', at: [[50, 1], [84, 16], [99, 50], [84, 84], [50, 99], [16, 84], [1, 50], [16, 16]], color: 'black' },
      { id: 'lantern_room', shape: 'cylinder', wide: 24, deep: 24, tall: 18, on: 'gallery', color: 'light_blue' },
      { id: 'lantern_bars', shape: 'box', wide: 1.5, deep: 1.5, tall: 18, on: 'lantern_room', sides: ['front', 'back', 'left', 'right'], color: 'black' },
      { id: 'cap', shape: 'cone', wide: 32, deep: 32, tall: 14, on: 'lantern_room', color: 'red', top: 12 },
      { id: 'cap_ball', shape: 'ball', wide: 5, deep: 5, tall: 5, on: 'cap', color: 'yellow' },
      { id: 'door', shape: 'door', wide: 11, deep: 4, tall: 18, on: 'band_1', sides: ['front'], at: [[50, 0]], color: 'blue', color2: 'white' },
      { id: 'windows', shape: 'window', wide: 7, deep: 3, tall: 9, on: 'band_3', sides: ['front', 'left'], color: 'white' },
      { id: 'cottage', shape: 'box', wide: 34, deep: 26, tall: 18, on: 'rock', at: [[90, 50]], color: 'cream', lines: 'across' },
      { id: 'cottage_roof', shape: 'roof', wide: 39, deep: 33, tall: 14, on: 'cottage', color: 'red' },
      { id: 'cottage_windows', shape: 'window', wide: 8, deep: 2, tall: 8, on: 'cottage', sides: ['front', 'back', 'right'], at: [[50, 50]], color: 'white' }
    ]
  },
  {
    title: 'a bookshelf full of books, 100 mm wide',
    // Not "shelf" or "rack": on their own those are plain boards and frames, made to exact sizes.
    words: ['bookshelf', 'bookcase', 'shelves', 'library', 'pantry'],
    plan: '100 wide, 28 deep, 130 tall. Back panel, two sides, a base, four shelves and a top with an overhang. Rows of books of different heights and colors on each shelf, a plant and a box.',
    pieces: [
      { id: 'base', shape: 'box', wide: 100, deep: 28, tall: 8, on: 'ground', at: [[0, 0]], color: 'brown' },
      { id: 'sides', shape: 'box', wide: 4, deep: 28, tall: 118, on: 'base', at: [[0, 50], [100, 50]], color: 'brown' },
      { id: 'back', shape: 'box', wide: 92, deep: 2, tall: 118, on: 'base', at: [[50, 100]], color: 'tan' },
      { id: 'shelves', shape: 'box', wide: 92, deep: 24, tall: 2.5, on: 'back', sides: ['front'], at: [[50, 25], [50, 50], [50, 75]], color: 'brown' },
      { id: 'top', shape: 'box', wide: 108, deep: 33, tall: 5, on: 'base', color: 'brown', round: 1.5, sink: -118 },
      { id: 'red_books', shape: 'box', wide: 7, deep: 17, tall: 22, on: 'shelves', at: [[4, 60], [30, 60], [66, 60]], color: 'red' },
      { id: 'blue_books', shape: 'box', wide: 6, deep: 17, tall: 19, on: 'shelves', at: [[12, 60], [38, 60], [58, 60]], color: 'blue' },
      { id: 'green_books', shape: 'box', wide: 8, deep: 17, tall: 24, on: 'shelves', at: [[20.5, 60], [48, 60], [75, 60]], color: 'dark_green' },
      { id: 'yellow_books', shape: 'box', wide: 5, deep: 17, tall: 20, on: 'shelves', at: [[84, 60], [90, 60]], color: 'yellow' },
      { id: 'bottom_books', shape: 'box', wide: 9, deep: 17, tall: 24, on: 'base', at: [[7, 50], [17.5, 50], [28, 50], [38.5, 50]], color: 'orange' },
      { id: 'storage_box', shape: 'box', wide: 32, deep: 20, tall: 17, on: 'base', at: [[90, 50]], color: 'cream', round: 2 },
      { id: 'box_handle', shape: 'bar', wide: 12, deep: 2.5, tall: 2.5, on: 'storage_box', sides: ['front'], at: [[50, 65]], color: 'brown' }
    ]
  },
  {
    title: 'a snowman with a top hat, 110 mm tall',
    words: ['snowman', 'person', 'man', 'woman', 'boy', 'girl', 'king', 'queen', 'santa', 'gnome', 'penguin', 'owl', 'chicken', 'bird', 'duck', 'doll', 'figure', 'figurine', 'wizard', 'knight', 'soldier', 'teddy', 'character', 'statue'],
    plan: '110 tall. Three stacked round balls, large to small. Coal eyes, carrot nose and buttons on the front, scarf round the neck with a hanging end, stick arms at both sides, black top hat with a red band.',
    pieces: [
      { id: 'snow', shape: 'cylinder', wide: 70, deep: 70, tall: 3, on: 'ground', at: [[0, 0]], color: 'light_blue' },
      { id: 'body', shape: 'ball', wide: 50, deep: 50, tall: 50, on: 'snow', color: 'white', sink: 6 },
      { id: 'chest', shape: 'ball', wide: 38, deep: 38, tall: 38, on: 'body', color: 'white', sink: 8 },
      { id: 'head', shape: 'ball', wide: 29, deep: 29, tall: 29, on: 'chest', color: 'white', sink: 5 },
      { id: 'scarf', shape: 'cylinder', wide: 27, deep: 27, tall: 5.5, on: 'chest', color: 'red', sink: 4.5 },
      { id: 'scarf_end', shape: 'box', wide: 7, deep: 3, tall: 18, on: 'chest', sides: ['front'], at: [[72, 70]], color: 'red', sink: 0 },
      { id: 'eyes', shape: 'ball', wide: 4.5, deep: 4.5, tall: 4.5, on: 'head', sides: ['front'], at: [[32, 64], [68, 64]], color: 'black', sink: 1 },
      { id: 'nose', shape: 'spike', wide: 5, deep: 15, tall: 5, on: 'head', sides: ['front'], at: [[50, 48]], color: 'orange' },
      { id: 'mouth', shape: 'ball', wide: 2.4, deep: 2.4, tall: 2.4, on: 'head', sides: ['front'], at: [[34, 30], [42, 25], [50, 23], [58, 25], [66, 30]], color: 'black', sink: 0.8 },
      { id: 'buttons', shape: 'ball', wide: 4.5, deep: 4.5, tall: 4.5, on: 'chest', sides: ['front'], at: [[50, 25], [50, 50], [50, 74]], color: 'black', sink: 1 },
      { id: 'arms', shape: 'spike', wide: 3.5, deep: 30, tall: 3.5, on: 'chest', sides: ['left', 'right'], at: [[50, 64]], color: 'brown', top: 60, sink: 2 },
      { id: 'hat_brim', shape: 'cylinder', wide: 33, deep: 33, tall: 2.5, on: 'head', color: 'black', sink: 5 },
      { id: 'hat_band', shape: 'cylinder', wide: 22.6, deep: 22.6, tall: 5, on: 'hat_brim', color: 'red' },
      { id: 'hat', shape: 'cylinder', wide: 22, deep: 22, tall: 20, on: 'hat_brim', color: 'black' }
    ]
  },
  {
    title: 'a fire truck with a ladder, 150 mm long',
    words: ['fire truck', 'fire engine', 'firetruck', 'crane', 'excavator', 'digger', 'bulldozer', 'dump', 'garbage', 'tank', 'forklift', 'combine', 'construction'],
    plan: '150 long, 46 deep, cab at the right. Long low chassis, box body at the left with lockers, cab with windows, turntable and a long ladder on the roof, light bar, hose reel, stripes, six wheels.',
    pieces: [
      { id: 'chassis', shape: 'box', wide: 148, deep: 42, tall: 9, on: 'ground', at: [[0, 0]], color: 'dark_gray', round: 1 },
      { id: 'body', shape: 'box', wide: 98, deep: 46, tall: 32, on: 'chassis', at: [[0, 50]], color: 'red', round: 2 },
      { id: 'cab', shape: 'box', wide: 44, deep: 46, tall: 36, on: 'chassis', at: [[100, 50]], color: 'red', round: 4 },
      { id: 'windshield', shape: 'box', wide: 38, deep: 1.5, tall: 15, on: 'cab', sides: ['right'], at: [[50, 80]], color: 'light_blue', round: 0.7 },
      { id: 'cab_windows', shape: 'box', wide: 15, deep: 1.5, tall: 13, on: 'cab', sides: ['front', 'back'], at: [[20, 80], [84, 80]], color: 'light_blue', round: 0.7 },
      { id: 'stripes', shape: 'box', wide: 97, deep: 0.8, tall: 4, on: 'body', sides: ['front', 'back'], at: [[50, 28]], color: 'white' },
      { id: 'lockers', shape: 'box', wide: 20, deep: 1.4, tall: 15, on: 'body', sides: ['front', 'back'], at: [[4, 85], [35, 85], [66, 85], [97, 85]], color: 'gray', lines: 'across' },
      { id: 'grille', shape: 'box', wide: 22, deep: 1.5, tall: 8, on: 'cab', sides: ['right'], at: [[50, 20]], color: 'gray', lines: 'across' },
      { id: 'headlights', shape: 'wheel', wide: 6, deep: 2, tall: 6, on: 'cab', sides: ['right'], at: [[8, 22], [92, 22]], color: 'yellow' },
      { id: 'bumper', shape: 'box', wide: 48, deep: 5, tall: 7, on: 'chassis', sides: ['right'], at: [[50, 50]], color: 'white', round: 1.5 },
      { id: 'light_bar', shape: 'box', wide: 9, deep: 34, tall: 5, on: 'cab', at: [[80, 50]], color: 'blue', round: 1.5 },
      { id: 'turntable', shape: 'cylinder', wide: 26, deep: 26, tall: 5, on: 'body', at: [[8, 50]], color: 'gray' },
      { id: 'ladder_rails', shape: 'box', wide: 124, deep: 2.5, tall: 5, on: 'body', at: [[12, 34], [12, 66]], color: 'white', sink: -5 },
      { id: 'ladder_rungs', shape: 'box', wide: 2, deep: 16, tall: 2, on: 'body', at: [[2, 50], [15, 50], [28, 50], [41, 50], [54, 50], [67, 50], [80, 50], [93, 50]], color: 'white', sink: -6.5 },
      { id: 'ladder_support', shape: 'box', wide: 5, deep: 18, tall: 5, on: 'body', at: [[92, 50]], color: 'gray' },
      { id: 'wheels', shape: 'tire', wide: 24, deep: 8, tall: 24, on: 'chassis', sides: ['front', 'back'], at: [[8, 70], [28, 70], [90, 70]], color: 'black', color2: 'gray', sink: 4 }
    ]
  },
  {
    title: 'a passenger jet, 160 mm long',
    words: ['jet', 'airliner', 'airplane', 'boeing', 'airbus', 'fighter'],
    plan: '160 long, nose to the right. Long white fuselage with a rounded nose and a tapering tail, wings low on both flanks with two engines under each, tailplane, tall colored fin, row of windows, cockpit windows, stripe.',
    pieces: [
      { id: 'fuselage', shape: 'bar', wide: 104, deep: 22, tall: 22, on: 'ground', at: [[0, 0]], color: 'white' },
      { id: 'nose', shape: 'nose', wide: 22, deep: 18, tall: 22, on: 'fuselage', sides: ['right'], color: 'white' },
      { id: 'tail', shape: 'spike', wide: 22, deep: 36, tall: 22, on: 'fuselage', sides: ['left'], color: 'white', top: 26 },
      { id: 'wings', shape: 'box', wide: 30, deep: 34, tall: 3.5, on: 'fuselage', sides: ['front', 'back'], at: [[58, 12]], color: 'gray', round: 1.5, sink: 2 },
      { id: 'wing_tips', shape: 'box', wide: 18, deep: 34, tall: 2.6, on: 'wings', sides: ['front'], at: [[10, 50]], color: 'gray', round: 1, sink: 1.5 },
      { id: 'engines', shape: 'bar', wide: 19, deep: 9, tall: 9, on: 'wings', sides: ['bottom'], at: [[90, 25]], color: 'blue' },
      { id: 'outer_engines', shape: 'bar', wide: 17, deep: 8, tall: 8, on: 'wing_tips', sides: ['bottom'], at: [[90, 60]], color: 'blue' },
      { id: 'tailplane', shape: 'box', wide: 15, deep: 22, tall: 2.5, on: 'tail', sides: ['front', 'back'], at: [[10, 50]], color: 'gray', round: 1, sink: 2 },
      { id: 'fin', shape: 'taper', wide: 24, deep: 2.6, tall: 28, on: 'tail', at: [[5, 50]], color: 'blue', top: 58 },
      { id: 'windows', shape: 'box', wide: 2.6, deep: 0.9, tall: 3.4, on: 'fuselage', sides: ['front', 'back'], at: [[6, 66], [14, 66], [22, 66], [30, 66], [38, 66], [46, 66], [54, 66], [62, 66], [70, 66], [78, 66], [86, 66]], color: 'black' },
      { id: 'cockpit', shape: 'box', wide: 12, deep: 2, tall: 4, on: 'nose', sides: ['front'], at: [[50, 80]], color: 'black', sink: 1 },
      { id: 'doors', shape: 'box', wide: 5, deep: 0.8, tall: 9, on: 'fuselage', sides: ['front', 'back'], at: [[97, 58]], color: 'gray' }
    ]
  },
  {
    title: 'a pirate ship, 150 mm long',
    words: ['pirate', 'galleon', 'warship', 'ship', 'viking', 'frigate'],
    plan: '150 long, bow to the right. Dark wooden hull of planks with a pointed bow and bowsprit, raised deck with a cabin at the left, three masts with square sails, crow\'s nest, black flag, cannons along both flanks, railings.',
    pieces: [
      { id: 'hull', shape: 'taper', wide: 92, deep: 30, tall: 26, on: 'ground', at: [[-12, 0]], color: 'brown', top: 112 },
      { id: 'bow', shape: 'prow', wide: 33, deep: 34, tall: 26, on: 'hull', sides: ['right'], at: [[50, 100]], color: 'brown' },
      { id: 'bowsprit', shape: 'spike', wide: 4, deep: 30, tall: 4, on: 'bow', sides: ['right'], at: [[50, 95]], color: 'tan', top: 60, sink: 3 },
      { id: 'deck', shape: 'box', wide: 100, deep: 31, tall: 2, on: 'hull', color: 'tan', lines: 'up' },
      { id: 'stern_cabin', shape: 'box', wide: 32, deep: 33, tall: 18, on: 'deck', at: [[0, 50]], color: 'brown', lines: 'across' },
      { id: 'stern_deck', shape: 'box', wide: 36, deep: 37, tall: 2.5, on: 'stern_cabin', color: 'tan' },
      { id: 'stern_rail', shape: 'fence', wide: 34, deep: 1.4, tall: 8, on: 'stern_deck', at: [[50, 0], [50, 100]], color: 'yellow' },
      { id: 'stern_windows', shape: 'window', wide: 7, deep: 1.5, tall: 9, on: 'stern_cabin', sides: ['left'], at: [[8, 50], [50, 50], [92, 50]], color: 'yellow' },
      { id: 'bands', shape: 'box', wide: 100, deep: 1.5, tall: 3, on: 'hull', sides: ['front', 'back'], at: [[50, 96]], color: 'yellow' },
      { id: 'cannons', shape: 'spike', wide: 4.5, deep: 7, tall: 4.5, on: 'hull', sides: ['front', 'back'], at: [[20, 62], [40, 62], [60, 62], [80, 62]], color: 'black', top: 85 },
      { id: 'masts', shape: 'cylinder', wide: 4, deep: 4, tall: 104, on: 'deck', at: [[45, 50], [86, 50]], color: 'tan' },
      { id: 'big_sails', shape: 'box', wide: 46, deep: 1.5, tall: 34, on: 'masts', sides: ['right'], at: [[50, 24]], color: 'cream' },
      { id: 'top_sails', shape: 'box', wide: 34, deep: 1.5, tall: 24, on: 'masts', sides: ['right'], at: [[50, 80]], color: 'cream' },
      { id: 'yards', shape: 'bar', wide: 50, deep: 3, tall: 3, on: 'masts', sides: ['right'], at: [[50, 51], [50, 85]], color: 'tan' },
      { id: 'crows_nest', shape: 'cylinder', wide: 13, deep: 13, tall: 6, on: 'masts', color: 'brown', sink: 8 },
      { id: 'flags', shape: 'box', wide: 1, deep: 15, tall: 9, on: 'masts', sides: ['left'], at: [[50, 100]], color: 'black' }
    ]
  },
  {
    title: 'a steam train engine, 130 mm long',
    words: ['train', 'steam engine', 'locomotive', 'tram', 'railway', 'wagon', 'carriage', 'metro'],
    plan: '130 long, 40 deep, pointing right. Flat chassis, round boiler lying along it, tall cab at the left with roof and windows, six wheels, chimney, dome, lamp, cowcatcher, buffers, coal bunker.',
    pieces: [
      { id: 'chassis', shape: 'box', wide: 124, deep: 32, tall: 7, on: 'ground', at: [[0, 0]], color: 'black', round: 1 },
      { id: 'cab', shape: 'box', wide: 34, deep: 38, tall: 44, on: 'chassis', at: [[14, 50]], color: 'red', round: 1.5 },
      { id: 'bunker', shape: 'box', wide: 15, deep: 34, tall: 22, on: 'chassis', at: [[0, 50]], color: 'red' },
      { id: 'boiler', shape: 'spike', wide: 28, deep: 62, tall: 28, on: 'cab', sides: ['right'], at: [[50, 15]], color: 'dark_green', top: 100 },
      { id: 'boiler_bands', shape: 'wheel', wide: 29, deep: 2, tall: 29, on: 'boiler', sides: ['right'], color: 'yellow', sink: 2 },
      { id: 'smokebox', shape: 'wheel', wide: 27, deep: 10, tall: 27, on: 'boiler', sides: ['right'], color: 'black' },
      { id: 'lamp', shape: 'wheel', wide: 9, deep: 4, tall: 9, on: 'smokebox', sides: ['right', 'front'], at: [[50, 80]], color: 'yellow' },
      { id: 'cab_roof', shape: 'box', wide: 42, deep: 45, tall: 4, on: 'cab', color: 'black', round: 1.5 },
      { id: 'cab_windows', shape: 'window', wide: 18, deep: 1.5, tall: 15, on: 'cab', sides: ['front', 'back'], at: [[50, 85]], color: 'yellow' },
      { id: 'chimney', shape: 'cone', wide: 11, deep: 11, tall: 20, on: 'boiler', at: [[92, 50]], color: 'black', top: 150 },
      { id: 'steam_dome', shape: 'dome', wide: 13, deep: 13, tall: 12, on: 'boiler', at: [[52, 50]], color: 'yellow' },
      { id: 'whistle', shape: 'cylinder', wide: 3, deep: 3, tall: 8, on: 'boiler', at: [[16, 50]], color: 'yellow' },
      { id: 'wheels', shape: 'tire', wide: 22, deep: 5, tall: 22, on: 'chassis', sides: ['front', 'back'], at: [[12, 80], [38, 80], [64, 80]], color: 'red', color2: 'yellow' },
      { id: 'small_wheels', shape: 'tire', wide: 14, deep: 5, tall: 14, on: 'chassis', sides: ['front', 'back'], at: [[92, 150]], color: 'red', color2: 'yellow' },
      { id: 'cowcatcher', shape: 'fin', wide: 30, deep: 12, tall: 11, on: 'chassis', sides: ['right'], at: [[50, 100]], color: 'red' }
    ]
  },
  {
    title: 'a village church, 120 mm long',
    words: ['church', 'chapel', 'cathedral', 'temple', 'mosque', 'monastery', 'abbey'],
    plan: '120 long, 60 deep, 135 tall. Stone nave standing on a plinth with a steep roof, square tower at the left end with a spire, tall windows along both sides, buttresses, door with steps in the tower, clock.',
    pieces: [
      { id: 'plinth', shape: 'box', wide: 122, deep: 60, tall: 4, on: 'ground', at: [[0, 0]], color: 'gray' },
      { id: 'nave', shape: 'box', wide: 80, deep: 46, tall: 36, on: 'plinth', at: [[95, 50]], color: 'cream', lines: 'across' },
      { id: 'nave_roof', shape: 'roof', wide: 86, deep: 56, tall: 32, on: 'nave', color: 'dark_gray' },
      { id: 'tower', shape: 'box', wide: 34, deep: 34, tall: 74, on: 'plinth', at: [[3, 50]], color: 'cream', lines: 'across' },
      { id: 'ledge', shape: 'box', wide: 38, deep: 38, tall: 3, on: 'tower', color: 'gray' },
      { id: 'spire', shape: 'pyramid', wide: 36, deep: 36, tall: 50, on: 'ledge', color: 'dark_gray' },
      { id: 'windows', shape: 'window', wide: 10, deep: 2, tall: 22, on: 'nave', sides: ['front', 'back'], at: [[12, 50], [50, 50], [88, 50]], color: 'white' },
      { id: 'buttresses', shape: 'fin', wide: 4, deep: 6, tall: 30, on: 'nave', sides: ['front', 'back'], at: [[31, 0], [69, 0], [100, 0]], color: 'gray' },
      { id: 'door', shape: 'door', wide: 15, deep: 2.5, tall: 25, on: 'tower', sides: ['front'], at: [[50, 0]], color: 'brown', color2: 'gray' },
      { id: 'clock', shape: 'wheel', wide: 13, deep: 1.5, tall: 13, on: 'tower', sides: ['front', 'left', 'back'], at: [[50, 90]], color: 'white' },
      { id: 'clock_hands', shape: 'box', wide: 1.2, deep: 0.8, tall: 5, on: 'clock', sides: ['front'], at: [[50, 82]], color: 'black' },
      { id: 'cross_post', shape: 'box', wide: 2, deep: 2, tall: 12, on: 'nave_roof', at: [[98, 50]], color: 'yellow' },
      { id: 'cross_bar', shape: 'box', wide: 7, deep: 2, tall: 2, on: 'nave_roof', at: [[99, 50]], color: 'yellow', sink: -7 }
    ]
  },
  {
    title: 'a big tree with a bench, 130 mm tall',
    words: ['tree', 'oak', 'pine', 'forest', 'flower', 'mushroom', 'cactus', 'plant', 'christmas', 'bush', 'garden', 'treehouse', 'palm'],
    plan: '130 tall. Round patch of grass, trunk that widens at the foot with roots, crown of overlapping leafy balls in two greens, red apples, bench beside the trunk, mushrooms.',
    pieces: [
      { id: 'grass', shape: 'cylinder', wide: 92, deep: 92, tall: 4, on: 'ground', at: [[0, 0]], color: 'green' },
      { id: 'trunk', shape: 'cone', wide: 24, deep: 24, tall: 58, on: 'grass', at: [[50, 60]], color: 'brown', top: 62 },
      { id: 'roots', shape: 'fin', wide: 5, deep: 11, tall: 14, on: 'trunk', sides: ['front', 'back', 'left', 'right'], at: [[50, 0]], color: 'brown' },
      { id: 'crown', shape: 'ball', wide: 62, deep: 62, tall: 62, on: 'trunk', color: 'dark_green', sink: 14 },
      { id: 'leaves', shape: 'ball', wide: 40, deep: 40, tall: 40, on: 'crown', sides: ['front', 'back', 'left', 'right'], at: [[50, 25]], color: 'green', sink: 1 },
      { id: 'top_leaves', shape: 'ball', wide: 42, deep: 42, tall: 42, on: 'crown', color: 'green', sink: 2 },
      { id: 'apples', shape: 'ball', wide: 6, deep: 6, tall: 6, on: 'leaves', sides: ['front'], at: [[25, 40], [70, 68], [60, 20]], color: 'red', sink: 1.5 },
      { id: 'bench_legs', shape: 'box', wide: 3, deep: 9, tall: 8, on: 'grass', at: [[33, 14], [67, 14]], color: 'dark_gray' },
      { id: 'bench_seat', shape: 'box', wide: 38, deep: 11, tall: 2, on: 'grass', at: [[50, 13]], color: 'tan', sink: -8 },
      { id: 'mushrooms', shape: 'cylinder', wide: 3, deep: 3, tall: 5, on: 'grass', at: [[86, 40], [90, 50]], color: 'white' },
      { id: 'mushroom_caps', shape: 'dome', wide: 8, deep: 8, tall: 4, on: 'mushrooms', color: 'red' }
    ]
  }
]
