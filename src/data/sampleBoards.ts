import type { JeopardyBoard } from '../types/game';

export const SAMPLE_BOARDS: JeopardyBoard[] = [
  {
    id: 'builtin-primetime-classics',
    title: 'Primetime Showdown',
    description:
      'A classic 6-category living-room championship spanning world capitals, cinema, science, food, tech, and wordplay.',
    author: 'Jeopardy Live Studio',
    ownerName: 'Jeopardy Live Studio',
    visibility: 'public',
    isBuiltIn: true,
    updatedAt: 1733000000000,
    categories: [
      {
        id: 'cat-world-stage',
        title: 'WORLD CAPITALS',
        clues: [
          {
            id: 'pc-0-0',
            value: 200,
            clue: 'This Japanese capital was formerly known as Edo until 1868.',
            answer: 'What is Tokyo?',
          },
          {
            id: 'pc-0-1',
            value: 400,
            clue: 'The Parthenon overlooks this ancient European capital from atop the Acropolis.',
            answer: 'What is Athens?',
          },
          {
            id: 'pc-0-2',
            value: 600,
            clue: 'Located along the Rideau Canal, this city was chosen by Queen Victoria as the capital of Canada.',
            answer: 'What is Ottawa?',
          },
          {
            id: 'pc-0-3',
            value: 800,
            clue: 'Sitting at roughly 9,350 feet in the Andes, this Ecuadorian city is one of the highest capitals in the world.',
            answer: 'What is Quito?',
          },
          {
            id: 'pc-0-4',
            value: 1000,
            clue: 'This northernmost capital of a sovereign state gets its name from the Norse for "Smoky Bay."',
            answer: 'What is Reykjavik?',
          },
        ],
      },
      {
        id: 'cat-silver-screen',
        title: 'SILVER SCREEN',
        clues: [
          {
            id: 'pc-1-0',
            value: 200,
            clue: 'In this 1993 Steven Spielberg blockbuster, dinosaur DNA is extracted from mosquitoes preserved in amber.',
            answer: 'What is Jurassic Park?',
          },
          {
            id: 'pc-1-1',
            value: 400,
            clue: 'Bong Joon-ho directed this 2019 South Korean thriller, the first non-English-language film to win Best Picture.',
            answer: 'What is Parasite?',
          },
          {
            id: 'pc-1-2',
            value: 600,
            clue: 'This 1999 sci-fi classic popularized "bullet time" cinematography and the choice between a red pill and a blue pill.',
            answer: 'What is The Matrix?',
          },
          {
            id: 'pc-1-3',
            value: 800,
            clue: 'Chihiro must work in a bathhouse for spirits to rescue her parents in this 2001 Studio Ghibli masterpiece.',
            answer: 'What is Spirited Away?',
            isDailyDouble: true,
          },
          {
            id: 'pc-1-4',
            value: 1000,
            clue: 'Orson Welles co-wrote, directed, and starred in this 1941 drama that opens with the mysterious word "Rosebud."',
            answer: 'What is Citizen Kane?',
          },
        ],
      },
      {
        id: 'cat-cosmos',
        title: 'THE COSMOS',
        clues: [
          {
            id: 'pc-2-0',
            value: 200,
            clue: 'Known as the Red Planet, its rusty hue comes from iron oxide dust across its surface.',
            answer: 'What is Mars?',
          },
          {
            id: 'pc-2-1',
            value: 400,
            clue: 'This largest moon of Saturn has a thick nitrogen atmosphere and liquid methane lakes.',
            answer: 'What is Titan?',
          },
          {
            id: 'pc-2-2',
            value: 600,
            clue: 'Light from the Sun takes roughly this many minutes to travel 93 million miles to Earth.',
            answer: 'What is 8 minutes (8 minutes 20 seconds)?',
          },
          {
            id: 'pc-2-3',
            value: 800,
            clue: 'Orbiting the Sun at the L2 Lagrange point, this infrared space telescope launched on Christmas Day 2021.',
            answer: 'What is the James Webb Space Telescope?',
          },
          {
            id: 'pc-2-4',
            value: 1000,
            clue: 'Named for an Indian-American astrophysicist, this limit of ~1.4 solar masses marks the maximum mass of a stable white dwarf.',
            answer: 'What is the Chandrasekhar limit?',
          },
        ],
      },
      {
        id: 'cat-culinary',
        title: 'CULINARY ARTS',
        clues: [
          {
            id: 'pc-3-0',
            value: 200,
            clue: 'Traditionally made with basil, pine nuts, garlic, olive oil, and Parmesan, this green sauce hails from Genoa.',
            answer: 'What is pesto?',
          },
          {
            id: 'pc-3-1',
            value: 400,
            clue: 'This French culinary term means "putting in place"—prepping and measuring all ingredients before cooking.',
            answer: 'What is mise en place?',
          },
          {
            id: 'pc-3-2',
            value: 600,
            clue: 'Harvested by hand from the stigmas of Crocus sativus flowers, this is the world’s most expensive spice by weight.',
            answer: 'What is saffron?',
          },
          {
            id: 'pc-3-3',
            value: 800,
            clue: 'This Japanese fermentation starter mold, Aspergillus oryzae, is essential for making miso, soy sauce, and sake.',
            answer: 'What is koji?',
          },
          {
            id: 'pc-3-4',
            value: 1000,
            clue: 'Named after the French chemist who described it in 1912, this chemical reaction creates the browned crust on seared steaks and toasted bread.',
            answer: 'What is the Maillard reaction?',
          },
        ],
      },
      {
        id: 'cat-tech-history',
        title: 'TECH & INVENTIONS',
        clues: [
          {
            id: 'pc-4-0',
            value: 200,
            clue: 'In 1989, Tim Berners-Lee drafted the proposal for this hypertext information system while working at CERN.',
            answer: 'What is the World Wide Web?',
          },
          {
            id: 'pc-4-1',
            value: 400,
            clue: 'This 19th-century mathematician wrote the first published algorithm intended for Charles Babbage’s Analytical Engine.',
            answer: 'Who is Ada Lovelace?',
          },
          {
            id: 'pc-4-2',
            value: 600,
            clue: 'Short for "light amplification by stimulated emission of radiation," the first working one was demonstrated in 1960.',
            answer: 'What is a laser?',
          },
          {
            id: 'pc-4-3',
            value: 800,
            clue: 'Invented at Bell Labs in 1947 by Bardeen, Brattain, and Shockley, this semiconductor device replaced bulky vacuum tubes.',
            answer: 'What is the transistor?',
            isDailyDouble: true,
          },
          {
            id: 'pc-4-4',
            value: 1000,
            clue: 'This short-range wireless standard was named after a 10th-century Danish king who united Denmark and Norway.',
            answer: 'What is Bluetooth?',
          },
        ],
      },
      {
        id: 'cat-wordplay',
        title: 'ENDS IN "X"',
        clues: [
          {
            id: 'pc-5-0',
            value: 200,
            clue: 'A mythical bird that rises anew from the ashes of its predecessor.',
            answer: 'What is a phoenix?',
          },
          {
            id: 'pc-5-1',
            value: 400,
            clue: 'The highest point or summit of a mountain, or the peak of a career.',
            answer: 'What is an apex (or climax)?',
          },
          {
            id: 'pc-5-2',
            value: 600,
            clue: 'A self-contradictory statement that may nonetheless reveal a deeper truth, like "less is more."',
            answer: 'What is a paradox?',
          },
          {
            id: 'pc-5-3',
            value: 800,
            clue: 'An ancient manuscript text in book form with bound pages rather than a continuous scroll.',
            answer: 'What is a codex?',
          },
          {
            id: 'pc-5-4',
            value: 1000,
            clue: 'Occurring twice a year in March and September, this astronomical moment gives Earth nearly equal day and night.',
            answer: 'What is an equinox?',
          },
        ],
      },
    ],
    finalJeopardy: {
      category: 'HISTORIC LANDMARKS',
      clue: 'Designed as a temporary entrance arch for the 1889 World’s Fair, its chief engineer initially had a 20-year permit before radio antennas saved it from demolition.',
      answer: 'What is the Eiffel Tower?',
    },
  },
  {
    id: 'builtin-double-arcade',
    title: 'Double Trouble: Games & Music',
    description:
      'High-stakes Double Jeopardy values ($400–$2000) packed with video games, iconic music, sports legends, mythology, and oddities.',
    author: 'Jeopardy Live Studio',
    ownerName: 'Jeopardy Live Studio',
    visibility: 'public',
    isBuiltIn: true,
    updatedAt: 1733000001000,
    categories: [
      {
        id: 'dt-0',
        title: 'VIDEO GAME WORLDS',
        clues: [
          {
            id: 'dt-0-0',
            value: 400,
            clue: 'Link repeatedly defends this fantasy kingdom from Ganon in The Legend of Zelda series.',
            answer: 'What is Hyrule?',
          },
          {
            id: 'dt-0-1',
            value: 800,
            clue: 'Alexey Pajitnov created this falling-tetromino puzzle phenomenon in Moscow in 1984.',
            answer: 'What is Tetris?',
          },
          {
            id: 'dt-0-2',
            value: 1200,
            clue: 'In this Valve puzzle classic, the sarcastic AI GLaDOS promises cake while testing your Portal Gun.',
            answer: 'What is Portal?',
          },
          {
            id: 'dt-0-3',
            value: 1600,
            clue: 'Set in the underwater dystopia of Rapture, this 2007 shooter made "Would you kindly?" an unforgettable twist.',
            answer: 'What is BioShock?',
          },
          {
            id: 'dt-0-4',
            value: 2000,
            clue: 'Eric Barone spent over four years solo-developing this beloved pixel-art farming RPG released in 2016.',
            answer: 'What is Stardew Valley?',
          },
        ],
      },
      {
        id: 'dt-1',
        title: 'CHART TOPPERS',
        clues: [
          {
            id: 'dt-1-0',
            value: 400,
            clue: 'This 1975 Queen epic fuses ballad, opera, and hard rock—and has no traditional chorus.',
            answer: 'What is "Bohemian Rhapsody"?',
          },
          {
            id: 'dt-1-1',
            value: 800,
            clue: 'Produced by Quincy Jones, this 1982 Michael Jackson LP remains the best-selling album of all time.',
            answer: 'What is Thriller?',
          },
          {
            id: 'dt-1-2',
            value: 1200,
            clue: 'Fleetwood Mac recorded this Grammy-winning 1977 album amid dramatic band breakups.',
            answer: 'What is Rumours?',
            isDailyDouble: true,
          },
          {
            id: 'dt-1-3',
            value: 1600,
            clue: 'Daft Punk’s 2013 hit "Get Lucky" features Nile Rodgers on guitar and this producer-singer on vocals.',
            answer: 'Who is Pharrell Williams?',
          },
          {
            id: 'dt-1-4',
            value: 2000,
            clue: 'This Icelandic avant-pop icon wore a famous swan dress to the 2001 Academy Awards.',
            answer: 'Who is Björk?',
          },
        ],
      },
      {
        id: 'dt-2',
        title: 'MYTH & LEGEND',
        clues: [
          {
            id: 'dt-2-0',
            value: 400,
            clue: 'In Norse mythology, this hammer wielded by Thor is forged by dwarven brothers Sindri and Brokkr.',
            answer: 'What is Mjölnir?',
          },
          {
            id: 'dt-2-1',
            value: 800,
            clue: 'This Greek hero blinded the Cyclops Polyphemus and spent ten years voyaging home to Ithaca.',
            answer: 'Who is Odysseus?',
          },
          {
            id: 'dt-2-2',
            value: 1200,
            clue: 'The jackal-headed Egyptian deity who guided souls and oversaw the weighing of the heart.',
            answer: 'Who is Anubis?',
          },
          {
            id: 'dt-2-3',
            value: 1600,
            clue: 'Flying too close to the sun melted the wax wings crafted by this master inventor for his son Icarus.',
            answer: 'Who is Daedalus?',
          },
          {
            id: 'dt-2-4',
            value: 2000,
            clue: 'In Arthurian legend, this mystical island is where Excalibur was forged and where King Arthur was taken after Camlann.',
            answer: 'What is Avalon?',
          },
        ],
      },
      {
        id: 'dt-3',
        title: 'SPORTS FEATS',
        clues: [
          {
            id: 'dt-3-0',
            value: 400,
            clue: 'Nicknamed "Lightning Bolt," this Jamaican sprinter set the 100m world record at 9.58 seconds in 2009.',
            answer: 'Who is Usain Bolt?',
          },
          {
            id: 'dt-3-1',
            value: 800,
            clue: 'Winning all four tennis majors in a single calendar year is known by this bridge-inspired term.',
            answer: 'What is a Grand Slam?',
          },
          {
            id: 'dt-3-2',
            value: 1200,
            clue: 'In 2023, this NBA forward surpassed Kareem Abdul-Jabbar to become the league’s all-time leading scorer.',
            answer: 'Who is LeBron James?',
          },
          {
            id: 'dt-3-3',
            value: 1600,
            clue: 'This American gymnast has five signature skills named after her across vault, balance beam, and floor.',
            answer: 'Who is Simone Biles?',
          },
          {
            id: 'dt-3-4',
            value: 2000,
            clue: 'Only one country—this South American powerhouse—has played in every single FIFA Men’s World Cup since 1930.',
            answer: 'What is Brazil?',
            isDailyDouble: true,
          },
        ],
      },
      {
        id: 'dt-4',
        title: 'STRANGE NATURE',
        clues: [
          {
            id: 'dt-4-0',
            value: 400,
            clue: 'This cephalopod has three hearts, blue copper-based blood, and neurons distributed through its eight arms.',
            answer: 'What is an octopus?',
          },
          {
            id: 'dt-4-1',
            value: 800,
            clue: 'Nicknamed "water bears," these microscopic animals can survive the vacuum of outer space.',
            answer: 'What are tardigrades?',
          },
          {
            id: 'dt-4-2',
            value: 1200,
            clue: 'This Australian marsupial is the only known animal in the world that produces cube-shaped droppings.',
            answer: 'What is a wombat?',
          },
          {
            id: 'dt-4-3',
            value: 1600,
            clue: 'Turritopsis dohrnii is nicknamed the "immortal" variety of this gelatinous sea creature because it can revert to its polyp stage.',
            answer: 'What is a jellyfish?',
          },
          {
            id: 'dt-4-4',
            value: 2000,
            clue: 'The giant sequoia "General Sherman" is the largest single-stem tree by volume, growing in this California national park.',
            answer: 'What is Sequoia National Park?',
          },
        ],
      },
      {
        id: 'dt-5',
        title: 'COLORFUL PHRASES',
        clues: [
          {
            id: 'dt-5-0',
            value: 400,
            clue: 'A rare, once-in-a-long-while event happens "once in a" this.',
            answer: 'What is a blue moon?',
          },
          {
            id: 'dt-5-1',
            value: 800,
            clue: 'A misleading clue in a mystery novel that distracts the reader from the real culprit.',
            answer: 'What is a red herring?',
          },
          {
            id: 'dt-5-2',
            value: 1200,
            clue: 'Someone with an extraordinary knack for keeping houseplants and gardens thriving is said to have this.',
            answer: 'What is a green thumb?',
          },
          {
            id: 'dt-5-3',
            value: 1600,
            clue: 'An expensive, burdensome possession that is hard to get rid of—originally gifted by kings of Siam.',
            answer: 'What is a white elephant?',
          },
          {
            id: 'dt-5-4',
            value: 2000,
            clue: 'In aviation, the flight data recorder is universally called this, even though it is actually painted bright orange.',
            answer: 'What is a black box?',
          },
        ],
      },
    ],
    finalJeopardy: {
      category: 'WORLD LITERATURE',
      clue: 'Published in 1818 when its author was just 20 years old, its original subtitle was "The Modern Prometheus."',
      answer: 'What is Frankenstein?',
    },
  },
];

export function createBlankBoard(
  title = 'My Custom Jeopardy Board',
  owner?: { uid: string; name: string }
): JeopardyBoard {
  const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const values = [200, 400, 600, 800, 1000];
  const categories = Array.from({ length: 6 }, (_, cIdx) => ({
    id: `${id}-cat-${cIdx}`,
    title: `CATEGORY ${cIdx + 1}`,
    clues: values.map((val, rIdx) => ({
      id: `${id}-${cIdx}-${rIdx}`,
      value: val,
      clue: '',
      answer: '',
      isDailyDouble: cIdx === 2 && rIdx === 3,
    })),
  }));

  return {
    id,
    title,
    description: 'Custom game show board',
    author: owner?.name || 'Custom Host',
    ownerId: owner?.uid,
    ownerName: owner?.name || 'Custom Host',
    visibility: 'private',
    isBuiltIn: false,
    updatedAt: Date.now(),
    categories,
    finalJeopardy: {
      category: 'FINAL CATEGORY',
      clue: '',
      answer: '',
    },
  };
}
