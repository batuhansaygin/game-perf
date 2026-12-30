using UnityEngine;

public class Enemy : MonoBehaviour
{
    [SerializeField] private Renderer body;
    [SerializeField] private float speed = 1.5f;

    public string DisplayName { get; private set; }
    public int Health { get; private set; } = 100;
    public bool IsAlive => Health > 0;

    private Transform target;

    public void Initialise(string displayName, Material skin)
    {
        DisplayName = displayName;
        body.sharedMaterial = skin;
        target = Camera.main.transform;
    }

    public void Damage(int amount) => Health = Mathf.Max(0, Health - amount);

    private void Update()
    {
        if (!IsAlive) return;
        var flat = target.position - transform.position;
        flat.y = 0f;
        transform.position += flat.normalized * (speed * Time.deltaTime);
    }
}
