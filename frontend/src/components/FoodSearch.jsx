import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { apiFetch, API_BASE_URL } from "../utils/api";
import Button from "./ui/Button";
import StatusBanner from "./ui/StatusBanner";
import "../styles/food-search.css";

const MIN_QUERY_LENGTH = 2;
const MAX_QUERY_LENGTH = 80;
const TYPING_DELAY_MS = 400;
const SOURCE_NAMES = {
  open_food_facts: "Open Food Facts",
  usda: "USDA FoodData Central",
};

// Calls onPick({ food_name, calories, protein_g, carbs_g, fat_g, per100g }).
function FoodSearch({ userId, onPick, inputRef }) {
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState({ term: "", foods: [], error: "" });
  const [database, setDatabase] = useState(null);
  const [isSearching, setIsSearching] = useState(false);
  // Only the newest search may show its answer. Picking a food also makes a running search outdated.
  const searchNumber = useRef(0);
  const term = query.trim();
  const canSearch = term.length >= MIN_QUERY_LENGTH;

  useEffect(() => {
    if (!userId || term.length < MIN_QUERY_LENGTH) {
      return;
    }

    let isCurrent = true;
    const timer = setTimeout(() => {
      fetchRecentFoods(userId, term).then(
        (foods) => isCurrent && setRecent({ term, foods, error: "" }),
        () => isCurrent && setRecent({ term, foods: [], error: "Your recent foods couldn't be loaded." })
      );
    }, TYPING_DELAY_MS);

    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [userId, term]);

  async function handleSearch(event) {
    event.preventDefault();

    if (!canSearch || isSearching) {
      return;
    }

    const number = ++searchNumber.current;
    setIsSearching(true);
    setDatabase(null);
    let outcome;

    try {
      outcome = { term, ...(await searchDatabases(term)), error: "" };
    } catch (requestError) {
      outcome = { term, results: [], sourcesFailed: [], error: requestError.message };
    }

    if (number === searchNumber.current) {
      setDatabase(outcome);
      setIsSearching(false);
    }
  }

  function pick(food) {
    searchNumber.current += 1;
    setIsSearching(false);
    setDatabase(null);
    setQuery("");
    onPick(food);
  }

  return (
    <div className="food-search">
      <form role="search" onSubmit={handleSearch}>
        <label>
          Find a food (optional)
          <input
            ref={inputRef}
            type="search"
            value={query}
            maxLength={MAX_QUERY_LENGTH}
            autoComplete="off"
            onChange={(event) => setQuery(event.target.value)}
            placeholder="e.g. banana"
          />
        </label>
        <Button type="submit" variant="secondary" icon={<Search />} disabled={!canSearch || isSearching}>
          {isSearching ? "Searching…" : "Search food database"}
        </Button>
      </form>

      {canSearch && <RecentFoods recent={recent} term={term} onPick={pick} />}

      <div role="status">
        {isSearching && (
          <p className="food-search-loading">Searching the food databases. This can take about 10 seconds.</p>
        )}
      </div>
      {database && term && <DatabaseResults database={database} onPick={pick} />}
    </div>
  );
}

function RecentFoods({ recent, term, onPick }) {
  if (recent.term !== term) {
    return <p className="food-hint" role="status">Looking through your recent foods…</p>;
  }

  if (recent.error) {
    return <p className="food-hint" role="status">{recent.error}</p>;
  }

  if (recent.foods.length === 0) {
    return <p className="food-hint" role="status">No match in your recent foods.</p>;
  }

  return (
    <section className="food-results">
      <h3>Your recent foods</h3>
      <ul>
        {recent.foods.map((food) => (
          <FoodOption
            key={food.food_name.toLowerCase()}
            name={food.food_name}
            detail={`Last logged ${food.last_logged_date}`}
            calories={`${formatNumber(food.calories)} kcal`}
            onClick={() => onPick({ ...getNutrition(food), food_name: food.food_name, per100g: false })}
          />
        ))}
      </ul>
    </section>
  );
}

function DatabaseResults({ database, onPick }) {
  const { term, results, sourcesFailed, error } = database;

  if (error) {
    return <StatusBanner tone="warning" title={error}>You can still enter the values yourself.</StatusBanner>;
  }

  if (results.length === 0 && sourcesFailed.length >= Object.keys(SOURCE_NAMES).length) {
    return (
      <StatusBanner tone="warning" title="The food databases aren't answering right now.">
        Try again later, or enter the values yourself.
      </StatusBanner>
    );
  }

  return (
    <>
      {sourcesFailed.length > 0 && (
        <StatusBanner tone="warning" title={`${sourcesFailed.map(getSourceName).join(" and ")} didn't answer.`}>
          Some foods may be missing.
        </StatusBanner>
      )}
      {results.length === 0 ? (
        <p className="food-hint" role="status">
          No foods found for “{term}”. Try a simpler name, or enter the values yourself.
        </p>
      ) : (
        <section className="food-results">
          <h3>Database results for “{term}”</h3>
          <p className="food-hint" role="status">Estimate — check the label. Values are per 100 g.</p>
          <ul>
            {results.map((food, index) => (
              <FoodOption
                key={`${food.source}-${food.source_ref}-${index}`}
                name={food.name}
                detail={[food.brand, getSourceName(food.source)].filter(Boolean).join(" · ")}
                calories={`${formatNumber(food.calories)} kcal`}
                onClick={() => onPick({ ...getNutrition(food), food_name: food.name, per100g: true })}
              />
            ))}
          </ul>
          <p className="food-hint">Food data from Open Food Facts and USDA FoodData Central.</p>
        </section>
      )}
    </>
  );
}

function FoodOption({ name, detail, calories, onClick }) {
  return (
    <li>
      <button type="button" onClick={onClick}>
        <span className="food-option-text">
          <strong>{name}</strong>
          <small>{detail}</small>
        </span>
        <span className="food-option-calories">{calories}</span>
      </button>
    </li>
  );
}

function getNutrition({ calories, protein_g, carbs_g, fat_g }) {
  return { calories, protein_g, carbs_g, fat_g };
}

function getSourceName(source) {
  return SOURCE_NAMES[source] || "Food database";
}

async function fetchRecentFoods(userId, term) {
  const response = await apiFetch(`${API_BASE_URL}/api/foods/recent/${userId}?q=${encodeURIComponent(term)}`);
  const data = await response.json();

  if (!response.ok || !Array.isArray(data.foods)) {
    throw new Error("Recent foods are not available.");
  }

  return data.foods;
}

async function searchDatabases(term) {
  let response;

  try {
    response = await apiFetch(`${API_BASE_URL}/api/food-search?q=${encodeURIComponent(term)}`);
  } catch {
    throw new Error("Can't reach CutSmart. Check your connection.");
  }

  const data = await response.json().catch(() => null);

  if (!response.ok || !Array.isArray(data?.results)) {
    throw new Error(data?.message || "Food search isn't available right now.");
  }

  return {
    results: data.results,
    sourcesFailed: Array.isArray(data.sources_failed) ? data.sources_failed : [],
  };
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 1 });
}

export default FoodSearch;
