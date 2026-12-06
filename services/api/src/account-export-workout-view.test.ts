import { describe,expect,it } from 'vitest'
import { workoutHistoryRows } from './account-export-workout-view.js'
import type { AccountDataSnapshot } from './account-data-export.js'

describe('readable portable workout history',()=>{
 it('left-joins all statuses and preserves empty exercises, exact facts, nulls and zero',()=>{
  const source: AccountDataSnapshot={format:'fit-account-data-v1',role:'client',clientId:null,exportedAt:'2026-12-06',timezone:'Europe/Moscow',counts:{},limitations:[],datasets:{
   clients:[{id:'one',full_name:'Тест'}],
   workouts:[{id:'empty',client_id:'one',workout_date:'2026-12-02',status:'planned'},{id:'done',client_id:'one',workout_date:'2026-12-01',status:'done'}],
   workout_exercises:[{id:'exercise',workout_id:'done',exercise_name:'Присед'},{id:'no-sets',workout_id:'done',exercise_name:'Растяжка'}],
   workout_sets:[{id:'s',workout_exercise_id:'exercise',plan_reps:'10',fact_reps:'0',fact_weight_kg:'20.25',confirmed_at:null}],
  }}
  const original=JSON.stringify(source),rows=workoutHistoryRows(source)
  expect(rows).toHaveLength(3)
  expect(rows[0]).toMatchObject({client_name:'Тест',workout_date:'2026-12-01',exercise_name:'Присед',plan_reps:'10',fact_reps:'0',fact_weight_kg:'20.25',confirmed_at:null})
  expect(rows[1]).toMatchObject({exercise_name:'Растяжка',set_id:null,fact_reps:null})
  expect(rows[2]).toMatchObject({workout_id:'empty',workout_status:'planned',exercise_id:null,set_id:null})
  expect(JSON.stringify(source)).toBe(original)
 })
})
