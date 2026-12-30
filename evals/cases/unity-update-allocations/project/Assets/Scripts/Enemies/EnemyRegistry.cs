using System.Collections.Generic;
using UnityEngine;

public class EnemyRegistry : MonoBehaviour
{
    [SerializeField] private Enemy prefab;
    [SerializeField] private Material[] skins;
    [SerializeField] private int count = 300;

    private readonly List<Enemy> all = new List<Enemy>();

    public IReadOnlyList<Enemy> All => all;

    private void Awake()
    {
        for (var i = 0; i < count; i++)
        {
            var angle = i * 2.399963f;
            var radius = 8f + Mathf.Sqrt(i) * 2f;
            var position = new Vector3(Mathf.Cos(angle) * radius, 0f, Mathf.Sin(angle) * radius);
            var enemy = Instantiate(prefab, position, Quaternion.identity, transform);
            enemy.Initialise("Raider " + i, skins[i % skins.Length]);
            all.Add(enemy);
        }
    }
}
