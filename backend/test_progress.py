"""Weight-trend check against the journey's goal."""
import unittest
from datetime import date, timedelta

from progress import assess_progress

START = date(2026, 11, 1)


def series(*points):
    return [(START + timedelta(days=day), weight) for day, weight in points]


class ProgressTest(unittest.TestCase):
    def check(self, goal, weights, status, change=None):
        result = assess_progress(goal, weights)
        self.assertEqual(set(result), {"status", "goal", "weekly_change_kg",
                                       "weekly_change_percent", "message"})
        self.assertEqual(result["status"], status, result)
        self.assertEqual(result["goal"], goal)
        self.assertTrue(result["message"])
        if change is not None:
            self.assertEqual(result["weekly_change_kg"], change)
        return result

    def test_not_enough_data(self):
        for weights in ([], series((0, 70)), series((0, 70), (10, 71)), series((0, 70), (13, 71))):
            with self.subTest(weights=weights):
                result = self.check("lose", weights, "not_enough_data")
                self.assertIsNone(result["weekly_change_kg"])
                self.assertIsNone(result["weekly_change_percent"])

    def test_bulk_too_fast(self):
        result = self.check("bulk", series((0, 70), (14, 71)), "too_fast", 0.5)
        self.assertEqual(result["weekly_change_percent"], 0.7)

    def test_bulk_on_track_and_off_track(self):
        self.check("bulk", series((0, 70), (14, 70.4)), "on_track", 0.2)
        self.check("bulk", series((0, 70), (14, 69.6)), "off_track", -0.2)

    def test_lose_on_track(self):
        self.check("lose", series((0, 80), (14, 79)), "on_track", -0.5)

    def test_lose_too_fast_and_off_track(self):
        self.check("lose", series((0, 80), (14, 78)), "too_fast", -1.0)
        self.check("lose", series((0, 80), (14, 80.4)), "off_track", 0.2)

    def test_maintain_off_track(self):
        self.check("maintain", series((0, 70), (14, 71)), "off_track", 0.5)
        self.check("maintain", series((0, 71), (14, 70)), "off_track", -0.5)
        self.check("maintain", series((0, 70), (14, 70.4)), "on_track", 0.2)

    def test_slope_uses_least_squares(self):
        # Noise that is symmetric around the middle day leaves the slope at -0.07 kg a day.
        # Comparing only the first and last entries gives the same answer for the first
        # series, but not for the second, where the last entry is an outlier.
        noise = (0.3, -0.2, 0.1, -0.2, 0.3)
        self.check("lose", series(*((day * 7, 80 - 0.49 * day + noise[day]) for day in range(5))),
                   "on_track", -0.49)
        outlier = series((0, 80), (7, 80), (14, 80), (21, 80), (28, 81))
        self.check("lose", outlier, "off_track", 0.2)

    def test_order_of_entries_does_not_matter(self):
        weights = series((0, 80), (7, 79.8), (14, 79))
        self.assertEqual(assess_progress("lose", weights), assess_progress("lose", weights[::-1]))


if __name__ == "__main__":
    unittest.main()
