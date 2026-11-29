// GraphQL queries sent to api.tarkov.dev. Kept in one place so `npm test` can check them
// against tarkov.dev's published schema (test/fixtures/tarkov-schema.graphql).

export const PRICE_SEARCH = `
query PriceSearch($name: String!, $gameMode: GameMode!, $limit: Int!) {
  items(name: $name, gameMode: $gameMode, lang: en, limit: $limit) {
    id
    name
    shortName
    width
    height
    iconLink
    avg24hPrice
    lastLowPrice
    updated
    sellFor { priceRUB vendor { name normalizedName } }
    usedInTasks { name }
    properties {
      ... on ItemPropertiesAmmo { caliber damage penetrationPower armorDamage fragmentationChance projectileCount initialSpeed tracer }
    }
    bartersFor {
      level
      buyLimit
      trader { name }
      taskUnlock { name }
      requiredItems { count item { id shortName avg24hPrice lastLowPrice buyFor { priceRUB } } }
      rewardItems { count item { id shortName } }
    }
    bartersUsing {
      level
      trader { name }
      taskUnlock { name }
      requiredItems { count item { id shortName avg24hPrice lastLowPrice buyFor { priceRUB } } }
      rewardItems { count item { id shortName avg24hPrice lastLowPrice sellFor { priceRUB } } }
    }
  }
}`;

export const EXTRACTS = `
query Extracts($gameMode: GameMode!) {
  maps(gameMode: $gameMode, lang: en) {
    normalizedName
    extracts { name faction position { x y z } }
  }
}`;

export const TASKS = `
query Tasks($gameMode: GameMode!) {
  tasks(gameMode: $gameMode, lang: en) {
    id
    name
    minPlayerLevel
    wikiLink
    kappaRequired
    trader { name }
    map { name normalizedName }
    objectives {
      id
      type
      description
      optional
      maps { name normalizedName }
      ... on TaskObjectiveItem { count foundInRaid items { id name shortName } requiredKeys { shortName } zones { map { normalizedName } position { x y z } } }
      ... on TaskObjectiveBasic { requiredKeys { shortName } zones { map { normalizedName } position { x y z } } }
      ... on TaskObjectiveMark { requiredKeys { shortName } zones { map { normalizedName } position { x y z } } }
      ... on TaskObjectiveQuestItem { count requiredKeys { shortName } zones { map { normalizedName } position { x y z } } possibleLocations { map { normalizedName } positions { x y z } } }
      ... on TaskObjectiveShoot { count requiredKeys { shortName } zones { map { normalizedName } position { x y z } } }
      ... on TaskObjectiveExtract { count requiredKeys { shortName } }
      ... on TaskObjectiveUseItem { count requiredKeys { shortName } zones { map { normalizedName } position { x y z } } }
    }
  }
}`;

export const CRAFTS = `
query Crafts($gameMode: GameMode!) {
  crafts(gameMode: $gameMode, lang: en) {
    id
    duration
    level
    station { id name }
    rewardItems { count item { id name avg24hPrice lastLowPrice sellFor { priceRUB } } }
    requiredItems { count attributes { type } item { id name avg24hPrice lastLowPrice buyFor { priceRUB } } }
  }
}`;

export const ITEM_NAMES = `
query ItemNames($ids: [ID]) {
  items(ids: $ids, lang: en) { id name shortName }
}`;

export const HIDEOUT = `
query Hideout($gameMode: GameMode!) {
  hideoutStations(gameMode: $gameMode, lang: en) {
    id
    name
    normalizedName
    levels {
      level
      constructionTime
      itemRequirements { count item { id name shortName } }
      stationLevelRequirements { level station { id name } }
      traderRequirements { value requirementType trader { name } }
      skillRequirements { name level }
    }
  }
}`;

export const AMMO = `
query Ammo($gameMode: GameMode!) {
  ammo(gameMode: $gameMode, lang: en) {
    caliber
    damage
    penetrationPower
    armorDamage
    projectileCount
    item { id name shortName avg24hPrice lastLowPrice buyFor { priceRUB } }
  }
}`;
