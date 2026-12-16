import knex, { type Knex } from 'knex';
import * as foundation from './migrations/001_foundation.js';
import * as management from './migrations/002_management.js';
import * as raffle from './migrations/003_raffle.js';
import * as registration from './migrations/004_direct_registration.js';
import * as preview from './migrations/005_prize_preview.js';
import * as namePicker from './migrations/006_name_picker.js';
import * as bingo from './migrations/007_bingo.js';
import * as bingoPrizes from './migrations/008_bingo_prizes.js';
import * as namePickerTitle from './migrations/009_name_picker_title.js';
import * as judging from './migrations/010_judging.js';
import * as bingoUndo from './migrations/011_bingo_undo.js';
import * as manualRolls from './migrations/012_manual_rolls.js';
import * as judgingReveals from './migrations/013_judging_reveals.js';
import * as judgingTeaser from './migrations/014_judging_teaser.js';
import * as spinDurations from './migrations/015_spin_durations.js';
import * as questionGame from './migrations/016_question_game.js';
import * as questionGameChoices from './migrations/017_question_game_choices.js';
import * as questionPresets from './migrations/018_question_presets.js';
import * as audienceVoting from './migrations/019_audience_voting.js';
import * as audienceNominations from './migrations/020_audience_nominations.js';
import * as audienceNomineePhotos from './migrations/021_audience_nominee_photos.js';
import * as eventParticipantGroups from './migrations/022_event_participant_groups.js';
import * as welcomeRegistrations from './migrations/023_welcome_registrations.js';
export function createDb(url: string): Knex {
  return knex({
    client: 'pg',
    connection: url,
    pool: { min: 0, max: 10 },
    acquireConnectionTimeout: 10000,
  });
}
// Explicit migration source works identically with tsx and compiled JavaScript.
export const migrationConfig = {
  migrationSource: {
    getMigrations: async () => [
      '001_foundation',
      '002_management',
      '003_raffle',
      '004_direct_registration',
      '005_prize_preview',
      '006_name_picker',
      '007_bingo',
      '008_bingo_prizes',
      '009_name_picker_title',
      '010_judging',
      '011_bingo_undo',
      '012_manual_rolls',
      '013_judging_reveals',
      '014_judging_teaser',
      '015_spin_durations',
      '016_question_game',
      '017_question_game_choices',
      '018_question_presets',
      '019_audience_voting',
      '020_audience_nominations',
      '021_audience_nominee_photos',
      '022_event_participant_groups',
      '023_welcome_registrations',
    ],
    getMigrationName: (name: string) => name,
    getMigration: async (name: string) =>
      name === '001_foundation'
        ? foundation
        : name === '002_management'
          ? management
          : name === '003_raffle'
            ? raffle
            : name === '004_direct_registration'
              ? registration
              : name === '005_prize_preview'
                ? preview
                : name === '006_name_picker'
                  ? namePicker
                  : name === '007_bingo'
                    ? bingo
                    : name === '008_bingo_prizes'
                      ? bingoPrizes
                      : name === '009_name_picker_title'
                        ? namePickerTitle
                        : name === '010_judging'
                          ? judging
                          : name === '011_bingo_undo'
                            ? bingoUndo
                            : name === '012_manual_rolls'
                              ? manualRolls
                              : name === '013_judging_reveals'
                                ? judgingReveals
                                : name === '014_judging_teaser'
                                  ? judgingTeaser
                                  : name === '015_spin_durations'
                                    ? spinDurations
                                    : name === '016_question_game'
                                      ? questionGame
                                      : name === '017_question_game_choices'
                                        ? questionGameChoices
                                        : name === '018_question_presets'
                                          ? questionPresets
                                          : name === '019_audience_voting'
                                            ? audienceVoting
                                            : name === '020_audience_nominations'
                                              ? audienceNominations
                                              : name === '021_audience_nominee_photos'
                                                ? audienceNomineePhotos
                                                : name === '022_event_participant_groups'
                                                  ? eventParticipantGroups
                                                  : welcomeRegistrations,
  },
};
