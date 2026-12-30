using System.Linq;
using TMPro;
using UnityEngine;

public class ScoreBoard : MonoBehaviour
{
    [SerializeField] private TMP_Text header;
    [SerializeField] private TMP_Text[] rows;
    [SerializeField] private EnemyRegistry registry;
    [SerializeField] private Transform player;

    private int score;
    private float elapsed;

    public void AddScore(int points) => score += points;

    private void Update()
    {
        elapsed += Time.deltaTime;
        header.text = "Score " + score + "  Time " + elapsed.ToString("F1") + "  Alive " + registry.All.Count(e => e.IsAlive);

        var nearest = registry.All
            .Where(e => e.IsAlive)
            .Select(e => new { e.DisplayName, Distance = Vector3.Distance(e.transform.position, player.position), e.Health })
            .OrderBy(x => x.Distance)
            .Take(rows.Length)
            .ToList();

        for (var i = 0; i < rows.Length; i++)
        {
            rows[i].text = i < nearest.Count
                ? $"{nearest[i].DisplayName.ToUpper()}  {nearest[i].Distance:F0} m  {nearest[i].Health} hp"
                : string.Empty;
        }
    }
}
